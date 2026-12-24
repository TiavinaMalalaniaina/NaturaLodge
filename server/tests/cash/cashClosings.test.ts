import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';
import { accountId, balance, totals } from '../helpers/ledger';
import { invalidateTreasuryAccessCache } from '../../src/lib/treasuryAccess';
import { businessDateOf } from '../../src/lib/businessDay';
import { importDeclared } from '../../src/services/cashClosing.service';
import { parseReports } from '../../scripts/gerance/parseRapportsGerance';
import { toImportItems } from '../../scripts/gerance/importRapportsGerance';

type Auth = { Authorization: string };

const MAIN = '530000';
const SMALL = '531100';

async function setup() {
  const manager = await createStaff('MANAGER');
  const gerant = await createStaff('GERANT');
  const main = await accountId(MAIN);
  return { manager, gerant, main };
}

const contribute = (auth: Auth, toAccountId: string, amount: number) =>
  request(app).post('/api/ledger/contributions').set(auth).send({ toAccountId, amount }).expect(201);
const open = (auth: Auth, accountIdValue: string) =>
  request(app).post('/api/cash-closings').set(auth).send({ accountId: accountIdValue });
const count = (auth: Auth, id: string, countedBalance: number) =>
  request(app).put(`/api/cash-closings/${id}/count`).set(auth).send({ countedBalance });
const submit = (auth: Auth, id: string, comment?: string) =>
  request(app).post(`/api/cash-closings/${id}/submit`).set(auth).send(comment ? { comment } : {});
const validate = (auth: Auth, id: string) =>
  request(app).post(`/api/cash-closings/${id}/validate`).set(auth);

// La contrainte « une clôture par caisse et par jour » empêche d'enchaîner deux clôtures le même
// jour : on recule la précédente d'un jour, comme si elle avait été faite la veille.
async function moveToYesterday(id: string) {
  const c = await prisma.cashClosing.findUniqueOrThrow({ where: { id } });
  await prisma.cashClosing.update({ where: { id }, data: { businessDate: new Date(c.businessDate.getTime() - 86_400_000) } });
}

describe('Clôtures de caisse', () => {
  beforeEach(resetDb);

  it('cycle complet : comptage à l\'aveugle, écart commenté, validation et écriture d\'écart (manquant)', async () => {
    const { manager, gerant, main } = await setup();
    await contribute(manager.auth, main, 100_000);

    const opened = await open(gerant.auth, main).expect(201);
    expect(opened.body.number).toMatch(/^CL-\d{4}-0001$/);
    expect(opened.body.status).toBe('DRAFT');
    expect(opened.body.figuresHidden).toBe(true);
    expect(opened.body.expectedBalance).toBeNull();

    const counted = await count(gerant.auth, opened.body.id, 95_000).expect(200);
    expect(counted.body.figuresHidden).toBe(false);
    expect(counted.body.expectedBalance).toBe(100_000);
    expect(counted.body.difference).toBe(-5_000);

    await submit(gerant.auth, opened.body.id).expect(409);
    const submitted = await submit(gerant.auth, opened.body.id, 'Monnaie rendue en trop').expect(200);
    expect(submitted.body.status).toBe('SUBMITTED');

    await validate(gerant.auth, opened.body.id).expect(403);
    const validated = await validate(manager.auth, opened.body.id).expect(200);
    expect(validated.body).toMatchObject({
      status: 'VALIDATED', openingBalance: 0, totalIn: 100_000, totalOut: 0,
      expectedBalance: 100_000, countedBalance: 95_000, difference: -5_000, drift: null,
    });
    expect(validated.body.adjustmentEntryId).toBeTruthy();

    expect(await balance(MAIN)).toBe(95_000);
    expect(await balance('658000')).toBe(5_000);
    const t = await totals();
    expect(t.debit).toBe(t.credit);

    await validate(manager.auth, opened.body.id).expect(409);
  });

  it('un excédent passe en 758000 ; un écart nul ne passe aucune écriture', async () => {
    const { manager, main } = await setup();
    await contribute(manager.auth, main, 50_000);

    const first = await open(manager.auth, main).expect(201);
    await count(manager.auth, first.body.id, 52_000).expect(200);
    await submit(manager.auth, first.body.id, 'Pourboire laissé').expect(200);
    await validate(manager.auth, first.body.id).expect(200);
    expect(await balance('758000')).toBe(-2_000);
    expect(await balance(MAIN)).toBe(52_000);

    await moveToYesterday(first.body.id);
    const entriesBefore = await prisma.journalEntry.count();
    const second = await open(manager.auth, main).expect(201);
    expect(second.body.openingBalance).toBe(52_000);
    await count(manager.auth, second.body.id, 52_000).expect(200);
    await submit(manager.auth, second.body.id).expect(200);
    const validated = await validate(manager.auth, second.body.id).expect(200);
    expect(validated.body.difference).toBe(0);
    expect(validated.body.adjustmentEntryId).toBeNull();
    expect(await prisma.journalEntry.count()).toBe(entriesBefore);
  });

  it('la clôture suivante repart du montant compté, et un mouvement après le comptage va à la suivante', async () => {
    const { manager, main } = await setup();
    await contribute(manager.auth, main, 100_000);
    const first = await open(manager.auth, main).expect(201);
    await count(manager.auth, first.body.id, 90_000).expect(200);
    // Encaissement après le comptage : n'appartient pas à cette clôture.
    await contribute(manager.auth, main, 30_000);
    await submit(manager.auth, first.body.id, 'Manquant').expect(200);
    const v1 = await validate(manager.auth, first.body.id).expect(200);
    expect(v1.body.expectedBalance).toBe(100_000);
    expect(v1.body.difference).toBe(-10_000);

    await moveToYesterday(first.body.id);
    const second = await open(manager.auth, main).expect(201);
    expect(second.body.openingBalance).toBe(90_000);
    expect(second.body.totalIn).toBe(30_000);
    expect(second.body.expectedBalance).toBe(120_000);
  });

  it('un virement sort de la caisse avec ses frais', async () => {
    const { manager, main } = await setup();
    const bank = await accountId('512100');
    await contribute(manager.auth, main, 200_000);
    await request(app).post('/api/ledger/transfer').set(manager.auth)
      .send({ fromAccountId: main, toAccountId: bank, amount: 150_000, fee: 2_000 }).expect(201);

    const opened = await open(manager.auth, main).expect(201);
    expect(opened.body.totalOut).toBe(152_000);
    expect(opened.body.expectedBalance).toBe(48_000);
    expect(opened.body.groups.map((g: { nature: string }) => g.nature).sort()).toEqual(['CONTRIBUTION', 'TRANSFER_OUT']);
  });

  it('deux ouvertures simultanées sur une caisse donnent une seule clôture', async () => {
    const { manager, gerant, main } = await setup();
    const [a, b] = await Promise.all([open(manager.auth, main), open(gerant.auth, main)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    expect(await prisma.cashClosing.count()).toBe(1);
  });

  it('refuse une seconde clôture le même jour et un compte qui n\'est pas une caisse d\'espèces', async () => {
    const { manager, main } = await setup();
    const c = await open(manager.auth, main).expect(201);
    await count(manager.auth, c.body.id, 0).expect(200);
    await submit(manager.auth, c.body.id).expect(200);
    await validate(manager.auth, c.body.id).expect(200);
    await open(manager.auth, main).expect(409);

    await open(manager.auth, await accountId('517100')).expect(409);
  });

  it('un recomptage remet la clôture en saisie et efface le montant', async () => {
    const { manager, gerant, main } = await setup();
    const c = await open(gerant.auth, main).expect(201);
    await count(gerant.auth, c.body.id, 1_000).expect(200);
    await submit(gerant.auth, c.body.id, 'À vérifier').expect(200);
    await count(gerant.auth, c.body.id, 2_000).expect(409);

    await request(app).post(`/api/cash-closings/${c.body.id}/recount`).set(gerant.auth).expect(403);
    const back = await request(app).post(`/api/cash-closings/${c.body.id}/recount`).set(manager.auth).expect(200);
    expect(back.body).toMatchObject({ status: 'DRAFT', countedBalance: null, cutoffAt: null });
  });

  it('un rôle limité à certaines caisses ne peut pas clôturer les autres', async () => {
    const { gerant, main } = await setup();
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'GERANT' } });
    await prisma.roleLedgerAccount.create({ data: { roleId: role.id, accountId: await accountId(SMALL) } });
    invalidateTreasuryAccessCache();
    try {
      await open(gerant.auth, main).expect(403);
      await open(gerant.auth, await accountId(SMALL)).expect(201);
      const report = await request(app).get('/api/cash-closings/daily').set(gerant.auth).expect(200);
      expect(report.body.rows.map((r: { account: { code: string } }) => r.account.code)).toEqual([SMALL]);
    } finally {
      await prisma.roleLedgerAccount.deleteMany({ where: { roleId: role.id } });
      invalidateTreasuryAccessCache();
    }
  });

  it('rapport journalier : caisses non clôturées avec leur solde, réservé au jour même sans permission rapports', async () => {
    const { manager, gerant, main } = await setup();
    await contribute(manager.auth, main, 40_000);

    const report = await request(app).get('/api/cash-closings/daily').set(manager.auth).expect(200);
    const row = report.body.rows.find((r: { account: { code: string } }) => r.account.code === MAIN);
    expect(row.closing).toBeNull();
    expect(row.endOfDayBalance).toBe(40_000);

    const asGerant = await request(app).get('/api/cash-closings/daily?date=2026-01-01').set(gerant.auth).expect(200);
    expect(asGerant.body.date).toBe(asGerant.body.today);
    expect(asGerant.body.rows.every((r: { endOfDayBalance: number | null }) => r.endOfDayBalance === null)).toBe(true);
  });
});

describe('Reprise de l\'historique (indicative)', () => {
  beforeEach(resetDb);

  const SAMPLE = [
    'RAPPORT JOURNALIER DU 1 Septembre 2026 ¦ Caisse ouverture : 100.000Ar ¦ Recette : ¦ Ch 201: 40.000Ar ¦ Dépense: ¦ Savon : 2.000Ar (petite caisse) ¦ Clous : 10.000Ar ¦ Caisse fermeture : 130.000Ar ¦ Petite caisse: 20.000Ar',
    'RAPPORT JOURNALIER DU 2 Septembre 2026 ¦ Caisse ouverture : 130.000Ar ¦ Recette : ¦ 0Ar ¦ Dépense: ¦ Lame 2: 500Ar ¦ Caisse fermeture : 130.000Ar ¦ Petite caisse: 19.500Ar',
  ].join('\n');

  it('crée des clôtures IMPORT sans aucune écriture, rejouable sans doublon', async () => {
    const { manager, gerant } = await setup();
    const items = toImportItems(parseReports(SAMPLE));
    const entriesBefore = await prisma.journalEntry.count();

    const first = await importDeclared(items);
    expect(first.created).toBe(4);
    const again = await importDeclared(items);
    expect(again).toMatchObject({ removed: 4, created: 4 });

    expect(await prisma.journalEntry.count()).toBe(entriesBefore);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.expense.count()).toBe(0);
    expect(await balance(MAIN)).toBe(0);

    const mainDay2 = await prisma.cashClosing.findFirstOrThrow({
      where: { source: 'IMPORT', account: { code: MAIN }, number: { contains: '2026-09-02' } },
    });
    // « Lame 2: 500Ar » : la caisse principale ne bouge pas, c'est la petite caisse qui paie.
    expect(mainDay2).toMatchObject({ openingBalance: 130_000, totalOut: 0, countedBalance: 130_000, difference: 0 });

    const detail = await request(app).get(`/api/cash-closings/${mainDay2.id}`).set(manager.auth).expect(200);
    expect(detail.body.source).toBe('IMPORT');
    await request(app).get(`/api/cash-closings/${mainDay2.id}`).set(gerant.auth).expect(403);
    await request(app).put(`/api/cash-closings/${mainDay2.id}/count`).set(manager.auth).send({ countedBalance: 1 }).expect(409);
  });

  it('la première clôture de l\'application part du grand livre, pas du reste déclaré', async () => {
    const { manager, main } = await setup();
    await importDeclared(toImportItems(parseReports(SAMPLE)));
    await contribute(manager.auth, main, 7_000);

    const opened = await open(manager.auth, main).expect(201);
    expect(opened.body.periodStart).toBeNull();
    expect(opened.body.openingBalance).toBe(0);
    expect(opened.body.expectedBalance).toBe(7_000);
  });
});

describe('Journée locale (Antananarivo)', () => {
  it('rattache 00 h 30 heure locale au jour même, pas à la veille', () => {
    expect(businessDateOf(new Date('2026-11-20T21:30:00Z'))).toBe('2026-11-21');
    expect(businessDateOf(new Date('2026-11-20T20:59:00Z'))).toBe('2026-11-20');
  });
});
