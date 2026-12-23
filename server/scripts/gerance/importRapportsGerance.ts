// Import des rapports journaliers de gérance (Messenger) en clôtures de caisse HISTORIQUES :
// indicatives, en lecture seule, sans aucune écriture comptable (docs/conception/CAISSES.md § 9 bis).
// Rejouable : remplace les clôtures importées précédemment.
//
// Usage : npx tsx scripts/gerance/importRapportsGerance.ts <fichier.txt> [--dry-run]

import { readFileSync } from 'node:fs';
import { parseReports, Report, ReportLine } from './parseRapportsGerance';
import type { DeclaredLineInput, ImportedClosingInput } from '../../src/services/cashClosing.service';

export const MAIN_CASH_CODE  = '530000';
export const SMALL_CASH_CODE = '531100';

const sum = (xs: ReportLine[]) => xs.reduce((s, x) => s + (x.amount ?? 0), 0);
const isSmallCashWarning = (w: string) => /petite caisse/i.test(w);

const toLine = (direction: DeclaredLineInput['direction']) => (l: ReportLine): DeclaredLineInput => ({
  direction, kind: l.kind, label: l.label, amount: l.amount, rooms: l.rooms,
});

export function toImportItems(reports: Report[]): ImportedClosingInput[] {
  const kept = reports.filter(r => !r.superseded && r.date);
  const items: ImportedClosingInput[] = [];
  let prevSmall: number | null = null;

  for (const r of kept) {
    const date = r.date!;
    const mainExpenses  = r.expenses.filter(x => !x.smallCash);
    const smallExpenses = r.expenses.filter(x => x.smallCash);
    const handed = r.handedOver ?? 0;

    // Caisse principale : la remise au responsable est une sortie (virement vers un autre compte, D12).
    const totalIn  = sum(r.receipts.filter(x => x.method === 'CASH'));
    const totalOut = sum(mainExpenses) + handed;
    const expected = r.opening !== null ? r.opening + totalIn - totalOut : null;
    items.push({
      accountCode: MAIN_CASH_CODE,
      businessDate: date,
      openingBalance: r.opening,
      totalIn, totalOut,
      expectedBalance: expected,
      countedBalance: r.endCash,
      difference: expected !== null && r.endCash !== null ? r.endCash - expected : null,
      comment: r.remark,
      warnings: r.warnings.filter(w => !isSmallCashWarning(w)),
      lines: [
        ...r.receipts.map(toLine('RECEIPT')),
        ...mainExpenses.map(toLine('EXPENSE')),
        ...(handed ? [{ direction: 'HANDOVER' as const, kind: 'OTHER', label: `Remise à ${r.handedOverTo ?? 'responsable'}`, amount: handed, rooms: [] }] : []),
      ],
    });

    if (r.smallCash !== null) {
      const out = sum(smallExpenses);
      const expectedSmall = prevSmall !== null ? prevSmall - out : null;
      items.push({
        accountCode: SMALL_CASH_CODE,
        businessDate: date,
        openingBalance: prevSmall,
        totalIn: 0, totalOut: out,
        expectedBalance: expectedSmall,
        countedBalance: r.smallCash,
        difference: expectedSmall !== null ? r.smallCash - expectedSmall : null,
        comment: null,
        warnings: r.warnings.filter(isSmallCashWarning),
        lines: smallExpenses.map(toLine('EXPENSE')),
      });
      prevSmall = r.smallCash;
    }
  }
  return items;
}

async function main() {
  const args = process.argv.slice(2);
  const input = args.find(a => !a.startsWith('--'));
  const dryRun = args.includes('--dry-run');
  if (!input) {
    console.error('Usage : npx tsx scripts/gerance/importRapportsGerance.ts <fichier.txt> [--dry-run]');
    process.exit(1);
  }
  const items = toImportItems(parseReports(readFileSync(input, 'utf8')));
  const main = items.filter(i => i.accountCode === MAIN_CASH_CODE).length;
  console.log(`${items.length} clôtures historiques à importer (${main} caisse principale, ${items.length - main} petite caisse).`);
  if (dryRun) { console.log('--dry-run : rien n\'est écrit.'); return; }

  const { importDeclared } = await import('../../src/services/cashClosing.service');
  const { prisma } = await import('../../src/lib/prisma');
  try {
    const result = await importDeclared(items);
    console.log(`Supprimées (ancien import) : ${result.removed} · créées : ${result.created}`);
    if (result.skipped.length) console.log(`Ignorées (journée déjà clôturée dans l'application) : ${result.skipped.join(', ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && /importRapportsGerance/.test(process.argv[1])) {
  // process.exit : le pool pg de src/lib/prisma garde le processus en vie après $disconnect.
  main().then(() => process.exit(0), err => { console.error(err); process.exit(1); });
}
