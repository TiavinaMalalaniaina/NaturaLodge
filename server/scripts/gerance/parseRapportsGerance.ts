// Lecture des rapports journaliers de gérance envoyés sur Messenger (texte brut, un rapport par
// ligne, « ¦ » = retour à la ligne) vers une structure exploitable par l'import des clôtures de
// caisse (docs/conception/CAISSES.md, § Reprise de l'historique).
//
// Usage : npx tsx scripts/gerance/parseRapportsGerance.ts <fichier.txt> [sortie.json]
// N'écrit rien en base. Le fichier source contient des données réelles : ne pas le versionner.

import { readFileSync, writeFileSync } from 'node:fs';

export type LineKind = 'ROOM' | 'SALE' | 'CANCELLATION_FEE' | 'LOAN' | 'SALARY' | 'OTHER';

export interface ReportLine {
  label:     string;
  amount:    number | null;   // null : montant masqué (« XXXXXXX ») ou non détaillé
  method:    'CASH' | 'MVOLA' | 'ORANGE_MONEY' | 'DIRECT_TO_MANAGER';
  smallCash: boolean;         // réglé par la petite caisse
  kind:      LineKind;
  rooms:     string[];        // numéros de chambre cités (101, 202…)
}

export interface Report {
  index:         number;      // ordre dans le fichier (1-based)
  header:        string;
  date:          string | null;   // AAAA-MM-JJ
  opening:       number | null;
  receipts:      ReportLine[];
  expenses:      ReportLine[];
  declaredTotal: number | null;   // « Total » quand le rapport en donne un
  closing:       number | null;
  closingNote:   string | null;
  handedOver:    number | null;   // remis au responsable (« Encaissé à Sahondra », « payé à »)
  handedOverTo:  string | null;
  remaining:     number | null;   // « Reste », « Ambiny caisse »
  smallCash:     number | null;   // solde de la petite caisse en fin de journée
  remark:        string | null;
  endCash:       number | null;   // espèces laissées en caisse principale (après remise)
  superseded:    boolean;         // remplacé par un rapport ultérieur de la même date
  warnings:      string[];
}

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8,
  septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};
const DEFAULT_YEAR = 2026;

const NUM = String.raw`\d{1,3}(?:[.\s]\d{3})+(?!\d)|\d+`;
const ROOM_REF = /\bch(?:ambre)?\s*-?\s*\d{3}(?:\s*[-&]\s*\d{3})*/gi;

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const toInt = (x: string) => Number(x.replace(/[.\s]/g, ''));
const fmt = (n: number) => `${n.toLocaleString('fr-FR')} Ar`;
const sum = (xs: ReportLine[]) => xs.reduce((s, x) => s + (x.amount ?? 0), 0);

// « 1.577.000ar », « 85 000 Ar », « Lame 2: 500Ar », « 421.000fmg/ 84.200Ar » (on garde l'ariary).
// Priorité au dernier nombre suivi de « ar », puis au dernier nombre après le dernier « : ».
export function parseAmount(raw: string): number | null {
  const text = raw.replace(/\d[\d.\s]*\s*fmg\s*\/?/gi, ' ');
  const withAr = [...text.matchAll(new RegExp(`(${NUM})\\s*ar\\b`, 'gi'))];
  if (withAr.length) return toInt(withAr[withAr.length - 1][1]);
  const tail = text.includes(':') ? text.slice(text.lastIndexOf(':') + 1) : text;
  const all = [...tail.matchAll(new RegExp(NUM, 'g'))];
  return all.length ? toInt(all[all.length - 1][0]) : null;
}

function parseHeaderDate(header: string, prev: string | null): { date: string | null; warning?: string } {
  const numeric = header.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (numeric) return { date: `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}` };

  const m = fold(header).match(/du\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?/);
  if (!m || !MONTHS[m[2]]) return { date: null, warning: 'Date illisible' };
  const prevYear = prev ? Number(prev.slice(0, 4)) : DEFAULT_YEAR;
  let year = m[3] ? Number(m[3]) : prevYear;
  let warning: string | undefined;
  if (year < prevYear) {
    warning = `Année ${year} corrigée en ${prevYear} (faute de frappe)`;
    year = prevYear;
  }
  return { date: `${year}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`, warning };
}

function classify(label: string, section: 'receipt' | 'expense'): Pick<ReportLine, 'kind' | 'rooms'> {
  const f = fold(label);
  const rooms = [...label.matchAll(ROOM_REF)].flatMap(r => r[0].match(/\d{3}/g) ?? []);
  if (section === 'receipt') {
    if (f.includes('annulation')) return { kind: 'CANCELLATION_FEE', rooms };
    if (rooms.length && !/sotro|verre|vaky/.test(f)) return { kind: 'ROOM', rooms };
    return { kind: 'SALE', rooms };
  }
  if (/pret|nindram|indram|credit/.test(f)) return { kind: 'LOAN', rooms };
  if (/karama|salaire/.test(f)) return { kind: 'SALARY', rooms };
  return { kind: 'OTHER', rooms };
}

function parseLine(seg: string, section: 'receipt' | 'expense'): ReportLine | null {
  const label = seg.replace(/^-\s*/, '').trim();
  const f = fold(label);
  if (!label || /^0\s*(ar)?$/i.test(label)) return null;
  const masked = /x{3,}/i.test(label);
  const direct = /recu par|directe?\b/.test(f);
  const amount = masked || direct ? null : parseAmount(label.replace(ROOM_REF, ' '));
  if (!masked && !direct && !amount) return null;
  const method: ReportLine['method'] =
    /mvola/.test(f) ? 'MVOLA' :
    /orange/.test(f) ? 'ORANGE_MONEY' :
    direct ? 'DIRECT_TO_MANAGER' : 'CASH';
  return { label, amount, method, smallCash: /petite caisse/.test(f), ...classify(label, section) };
}

function parseReport(line: string, index: number, prevDate: string | null): Report {
  const segs = line.split('¦').map(s => s.trim());
  const header = segs[0];
  const { date, warning } = parseHeaderDate(header, prevDate);
  const r: Report = {
    index, header, date, opening: null, receipts: [], expenses: [], declaredTotal: null,
    closing: null, closingNote: null, handedOver: null, handedOverTo: null, remaining: null,
    smallCash: null, remark: null, endCash: null, superseded: false, warnings: warning ? [warning] : [],
  };
  let section: 'none' | 'receipt' | 'expense' | 'remark' = 'none';
  const remark: string[] = [];
  let pendingReceipt: ReportLine | null = null;

  for (const seg of segs.slice(1)) {
    const f = fold(seg);
    const value = () => parseAmount(seg.includes(':') ? seg.slice(seg.indexOf(':') + 1) : seg);
    if (/^caisse ouverture/.test(f)) { r.opening = value(); section = 'none'; continue; }
    if (/^recette/.test(f)) { section = 'receipt'; continue; }
    if (/^depense/.test(f)) { section = 'expense'; continue; }
    if (/^caisse fermeture/.test(f)) {
      r.closing = value();
      r.closingNote = seg.slice(seg.indexOf(':') + 1).replace(/^[\s\d.]+ar/i, '').trim() || null;
      section = 'none'; continue;
    }
    if (/^total\s*:/.test(f)) { r.declaredTotal = value(); continue; }
    if (/^encaisse a/.test(f)) {
      r.handedOver = value();
      r.handedOverTo = seg.match(/encaiss[ée] à\s*([^:]+)/i)?.[1].trim() ?? null;
      continue;
    }
    if (/paye a\s/.test(f)) {
      r.handedOver = parseAmount(seg);
      r.handedOverTo = seg.match(/payé à\s*@?(.+)$/i)?.[1].trim() ?? null;
      continue;
    }
    if (/^(reste|ambiny caisse)/.test(f)) { r.remaining = value(); continue; }
    if (/^petite caisse\s*:/.test(f)) { r.smallCash = value(); section = 'none'; continue; }
    if (/^(remarque|fanamarihana)/.test(f)) { section = 'remark'; continue; }

    if (section === 'receipt' || section === 'expense') {
      // « Ch 101-102-201-202 » puis « Espèce reçu par Sahondra (directe) » : une seule recette.
      if (section === 'receipt' && pendingReceipt && /recu par|directe?\b/.test(f)) {
        Object.assign(pendingReceipt, { method: 'DIRECT_TO_MANAGER', label: `${pendingReceipt.label} — ${seg}` });
        pendingReceipt = null;
        continue;
      }
      const parsed = parseLine(seg, section);
      if (parsed) {
        (section === 'receipt' ? r.receipts : r.expenses).push(parsed);
      } else if (section === 'receipt' && ROOM_REF.test(seg)) {
        ROOM_REF.lastIndex = 0;
        pendingReceipt = { label: seg, amount: null, method: 'CASH', smallCash: false, ...classify(seg, 'receipt') };
        r.receipts.push(pendingReceipt);
      } else if (seg && !/^0\s*(ar)?$/i.test(seg)) {
        if (/^\(.*\)$/.test(seg)) remark.push(seg);
        else r.warnings.push(`Ligne ignorée : « ${seg} »`);
      }
    } else if (section === 'remark' && seg && !/^\.+$/.test(seg)) {
      remark.push(seg);
    }
  }
  r.remark = remark.length ? remark.join(' / ') : null;

  // « Savony … (petite caisse) » saisi sous Recette : c'est une dépense de la petite caisse.
  for (const rec of [...r.receipts]) {
    if (rec.smallCash && rec.kind === 'SALE') {
      r.receipts.splice(r.receipts.indexOf(rec), 1);
      r.warnings.push(`« ${rec.label} » déplacé de Recette vers Dépense`);
      const same = r.expenses.find(e => e.amount === rec.amount && !e.smallCash);
      if (same) Object.assign(same, { label: rec.label, smallCash: true });
      else r.expenses.push({ ...rec, kind: 'OTHER' });
    }
  }
  for (const rec of r.receipts) {
    if (rec.amount === null && rec.method === 'DIRECT_TO_MANAGER') {
      r.warnings.push(`Recette remise directement au responsable, montant non indiqué : « ${rec.label} »`);
    } else if (rec.amount === null) {
      r.warnings.push(`Recette sans montant (modèle non rempli) : « ${rec.label} »`);
    }
  }
  return r;
}

// Contrôles arithmétiques : ce sont les écarts que la comparaison devra montrer.
function checkConsistency(reports: Report[]) {
  // Plusieurs rapports pour une date : le dernier corrige les précédents.
  const lastByDate = new Map<string, Report>();
  for (const r of reports) if (r.date) lastByDate.set(r.date, r);
  for (const r of reports) {
    const last = r.date ? lastByDate.get(r.date) : undefined;
    if (last && last !== r) {
      r.superseded = true;
      r.warnings.push(`Remplacé par le rapport n° ${last.index} de la même date`);
    }
  }

  let prevMain: Report | null = null;
  let prevSmall: Report | null = null;

  for (const r of reports.filter(x => !x.superseded)) {
    const cashIn = sum(r.receipts.filter(x => x.method === 'CASH'));
    const handed = r.handedOver ?? 0;
    const expectedFor = (out: number) => (r.opening ?? 0) + cashIn - out;
    // La fermeture est tantôt notée avant la remise au responsable, tantôt après.
    const fits = (out: number) => r.closing !== null &&
      (r.closing === expectedFor(out) || (handed > 0 && r.closing === expectedFor(out) - handed));

    // Dépense non marquée mais réglée par la petite caisse : la caisse principale ne bouge pas
    // et la petite caisse baisse du même montant.
    const smallDrop = prevSmall?.smallCash != null && r.smallCash !== null ? prevSmall.smallCash - r.smallCash : null;
    const unmarked = r.expenses.filter(x => !x.smallCash);
    if (r.opening !== null && unmarked.length && !fits(sum(unmarked)) && smallDrop !== null) {
      const alreadySmall = sum(r.expenses.filter(x => x.smallCash));
      const candidates: ReportLine[][] = [unmarked, ...unmarked.map(x => [x])];
      const hit = candidates.find(c => fits(sum(unmarked) - sum(c)) && smallDrop === alreadySmall + sum(c));
      if (hit) {
        hit.forEach(x => { x.smallCash = true; });
        r.warnings.push(`Réglé par la petite caisse (déduit des soldes) : ${hit.map(x => `« ${x.label} »`).join(', ')}`);
      }
    }

    const cashOut = sum(r.expenses.filter(x => !x.smallCash));
    const expected = expectedFor(cashOut);
    if (r.opening !== null && r.closing !== null) {
      if (r.closing === expected) {
        r.endCash = r.remaining ?? r.closing - handed;
      } else if (handed > 0 && r.closing === expected - handed) {
        r.endCash = r.closing;
      } else {
        r.endCash = r.remaining ?? r.closing;
        // Avec une remise, on compare à la valeur la plus proche (avant ou après remise).
        const afterHandover = expected - handed;
        const ref = handed > 0 && Math.abs(r.closing - afterHandover) < Math.abs(r.closing - expected) ? afterHandover : expected;
        r.warnings.push(`Fermeture déclarée ${fmt(r.closing)} ≠ calculée ${fmt(ref)}${ref !== expected ? ` (après remise de ${fmt(handed)})` : ''} : écart ${fmt(r.closing - ref)}`);
      }
    }
    if (prevMain?.endCash != null && r.opening !== null && prevMain.endCash !== r.opening) {
      r.warnings.push(`Ouverture ${fmt(r.opening)} ≠ reste en caisse au rapport précédent ${fmt(prevMain.endCash)} (n° ${prevMain.index}) : écart ${fmt(r.opening - prevMain.endCash)}`);
    }
    if (r.closing !== null) prevMain = r;

    if (prevSmall?.smallCash != null && r.smallCash !== null) {
      const delta = r.smallCash - prevSmall.smallCash;
      const out = sum(r.expenses.filter(x => x.smallCash));
      if (delta > -out) {
        r.warnings.push(`Petite caisse réapprovisionnée sans mouvement déclaré : +${fmt(delta + out)} (${fmt(prevSmall.smallCash)} → ${fmt(r.smallCash)})`);
      } else if (delta < -out) {
        r.warnings.push(`Petite caisse : ${fmt(-delta - out)} sortis sans dépense déclarée (${fmt(prevSmall.smallCash)} → ${fmt(r.smallCash)})`);
      }
    }
    if (r.smallCash !== null) prevSmall = r;
  }
}

export function parseReports(text: string): Report[] {
  const lines = text.split(/\r?\n/).filter(l => fold(l).startsWith('rapport journalier'));
  const reports: Report[] = [];
  let prevDate: string | null = null;
  lines.forEach((line, i) => {
    const r = parseReport(line, i + 1, prevDate);
    reports.push(r);
    if (r.date) prevDate = r.date;
  });
  checkConsistency(reports);
  return reports;
}

function main() {
  const [input, output] = process.argv.slice(2);
  if (!input) {
    console.error('Usage : npx tsx scripts/gerance/parseRapportsGerance.ts <fichier.txt> [sortie.json]');
    process.exit(1);
  }
  const reports = parseReports(readFileSync(input, 'utf8'));
  if (output) writeFileSync(output, JSON.stringify(reports, null, 2), 'utf8');

  const kept = reports.filter(r => !r.superseded);
  console.log(`${reports.length} rapports lus (${kept.length} retenus), du ${kept[0]?.date} au ${kept.at(-1)?.date}.`);
  console.log(`${kept.filter(r => r.warnings.length).length} rapports retenus avec au moins une remarque de contrôle.\n`);
  for (const r of reports) {
    const main  = (xs: ReportLine[]) => fmt(sum(xs.filter(x => !x.smallCash)));
    const small = fmt(sum(r.expenses.filter(x => x.smallCash)));
    console.log(`${String(r.index).padStart(2)} ${r.date ?? '????-??-??'}${r.superseded ? ' (remplacé)' : ''}  ouv ${fmt(r.opening ?? 0)}  +${main(r.receipts)}  -${main(r.expenses)}  ferm ${fmt(r.closing ?? 0)}${r.handedOver ? `  remis ${fmt(r.handedOver)}` : ''}  | pc ${r.smallCash === null ? '—' : fmt(r.smallCash)} (-${small})`);
    for (const w of r.warnings) console.log(`     ⚠ ${w}`);
  }
}

if (process.argv[1] && /parseRapportsGerance/.test(process.argv[1])) main();
