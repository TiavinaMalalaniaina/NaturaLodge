import { prisma } from './prisma';
import { ForbiddenError } from '../errors/AppError';
import { roleHasPermission } from './permissions';

// Accès par rôle aux comptes de TRÉSORERIE (voir modèle RoleLedgerAccount). Cache mémoire
// process-local sur le même modèle que lib/permissions.ts — la config change rarement et seulement
// depuis l'écran Accès trésorerie (ADMIN), qui appelle invalidateTreasuryAccessCache().
//
// Voir et utiliser sont deux droits distincts (un rôle porteur de `ledger.access_all_accounts`
// court-circuite tout) :
//  - visibilité (solde, relevé, clôtures) : un rôle SANS aucune ligne voit tous les comptes (défaut
//    non-régressif) ; un rôle AVEC des lignes ne voit que ceux marqués `canView` ;
//  - usage (encaisser, rembourser, payer une dépense, virement au départ ou à l'arrivée) : si le
//    rôle a au moins un compte coché pour cet usage, seuls les comptes cochés conviennent, visibles
//    ou non ; sinon tout compte visible convient.

export const TREASURY_USAGES = ['PAYMENT', 'REFUND', 'EXPENSE', 'TRANSFER_FROM', 'TRANSFER_TO'] as const;
export type TreasuryUsage = typeof TREASURY_USAGES[number];

const FORBIDDEN_MESSAGE: Record<TreasuryUsage, string> = {
  PAYMENT:       "Votre rôle ne peut pas encaisser sur ce compte.",
  REFUND:        "Votre rôle ne peut pas rembourser depuis ce compte.",
  EXPENSE:       "Votre rôle ne peut pas payer de dépense depuis ce compte.",
  TRANSFER_FROM: "Votre rôle ne peut pas émettre de virement depuis ce compte.",
  TRANSFER_TO:   "Votre rôle ne peut pas émettre de virement vers ce compte.",
};

type RoleAccess = { visible: Set<string>; usable: Record<TreasuryUsage, Set<string>> };

let cache: Map<string, RoleAccess> | null = null;
let loading: Promise<Map<string, RoleAccess>> | null = null;

async function loadCache(): Promise<Map<string, RoleAccess>> {
  const rows = await prisma.roleLedgerAccount.findMany({ include: { role: { select: { name: true } } } });
  const map = new Map<string, RoleAccess>();
  for (const r of rows) {
    let ra = map.get(r.role.name);
    if (!ra) {
      ra = {
        visible: new Set(),
        usable: { PAYMENT: new Set(), REFUND: new Set(), EXPENSE: new Set(), TRANSFER_FROM: new Set(), TRANSFER_TO: new Set() },
      };
      map.set(r.role.name, ra);
    }
    if (r.canView)            ra.visible.add(r.accountId);
    if (r.canReceivePayments) ra.usable.PAYMENT.add(r.accountId);
    if (r.canRefund)          ra.usable.REFUND.add(r.accountId);
    if (r.canPayExpenses)     ra.usable.EXPENSE.add(r.accountId);
    if (r.canTransferFrom)    ra.usable.TRANSFER_FROM.add(r.accountId);
    if (r.canTransferTo)      ra.usable.TRANSFER_TO.add(r.accountId);
  }
  return map;
}

async function getCache(): Promise<Map<string, RoleAccess>> {
  if (cache) return cache;
  if (!loading) {
    loading = loadCache().then(map => { cache = map; loading = null; return map; });
  }
  return loading;
}

export function invalidateTreasuryAccessCache(): void {
  cache = null;
}

// null = aucune restriction : permission globale, ou rôle jamais configuré.
async function restrictionsOf(roleName: string): Promise<RoleAccess | null> {
  if (await roleHasPermission(roleName, 'ledger.access_all_accounts')) return null;
  return (await getCache()).get(roleName) ?? null;
}

export async function canViewCashAccount(roleName: string, accountId: string): Promise<boolean> {
  return (await cashAccountVisibilityFilter(roleName))(accountId);
}

export async function assertCanViewCashAccount(roleName: string, accountId: string): Promise<void> {
  if (!(await canViewCashAccount(roleName, accountId))) {
    throw new ForbiddenError("Vous n'avez pas accès à ce compte de trésorerie.");
  }
}

// Prédicat synchrone une fois le cache résolu — pour filtrer une liste de comptes en une passe.
export async function cashAccountVisibilityFilter(roleName: string): Promise<(accountId: string) => boolean> {
  const ra = await restrictionsOf(roleName);
  return (accountId: string) => !ra || ra.visible.has(accountId);
}

// Comptes de trésorerie visibles du rôle, pour un filtre en base ; null = tous.
export async function visibleCashAccountIds(roleName: string): Promise<string[] | null> {
  const ra = await restrictionsOf(roleName);
  return ra ? [...ra.visible] : null;
}

export async function cashAccountUsageFilter(roleName: string, usage: TreasuryUsage): Promise<(accountId: string) => boolean> {
  const ra = await restrictionsOf(roleName);
  if (!ra) return () => true;
  const allowed = ra.usable[usage].size > 0 ? ra.usable[usage] : ra.visible;
  return (accountId: string) => allowed.has(accountId);
}

export async function assertCanUseCashAccount(roleName: string, accountId: string, usage: TreasuryUsage): Promise<void> {
  if (!(await cashAccountUsageFilter(roleName, usage))(accountId)) {
    throw new ForbiddenError(FORBIDDEN_MESSAGE[usage]);
  }
}
