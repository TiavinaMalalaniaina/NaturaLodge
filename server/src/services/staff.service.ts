import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LOCK_KEYS, lockForTransaction } from '../lib/advisoryLock';
import { NotFoundError, ConflictError, ForbiddenError } from '../errors/AppError';
import { roleHasPermission } from '../lib/permissions';
import { OPEN_TASK_STATUSES } from '../lib/taskDue';
import { StaffInput, StaffUpdateInput } from '../validation/staff.schema';

export interface Actor { id: string; role: string }
export type StaffAction = 'edit' | 'assign' | 'reset_password' | 'revoke_sessions' | 'delete';

// Un rôle qui gère les permissions peut tout s'accorder : seul un tel rôle touche à ces comptes.
const ADMIN_PERMISSION = 'permissions.manage';

const select = {
  id: true, username: true, email: true, name: true,
  role: { select: { id: true, name: true } },
  status: true, avatar: true, joinedDate: true, lastLogin: true, lastActiveAt: true, isFirstLogin: true,
} satisfies Prisma.UserSelect;

type StaffRow = Prisma.UserGetPayload<{ select: typeof select }>;

async function actionsFor(actor: Actor, member: StaffRow): Promise<StaffAction[]> {
  const has = (key: string) => roleHasPermission(actor.role, key);
  if (await roleHasPermission(member.role.name, ADMIN_PERMISSION) && !(await has(ADMIN_PERMISSION))) return [];

  const isSelf = member.id === actor.id;
  const actions: StaffAction[] = [];
  if (await has('staff.update')) actions.push('edit');
  // Sur soi-même : ni rôle, ni statut, ni suppression ; son mot de passe se change dans « Mon compte ».
  if (isSelf) return actions;
  if (await has('staff.assign_role')) actions.push('assign');
  if (await has('staff.manage_password')) actions.push('reset_password', 'revoke_sessions');
  // Supprimer un compte qui a servi effacerait l'auteur de ses saisies : on le désactive.
  if (!member.lastLogin && await has('staff.delete')) actions.push('delete');
  return actions;
}

const present = async (actor: Actor, { isFirstLogin, ...member }: StaffRow) =>
  ({ ...member, mustChangePassword: isFirstLogin, actions: await actionsFor(actor, { ...member, isFirstLogin }) });

async function findMember(tx: Prisma.TransactionClient, id: string): Promise<StaffRow> {
  const member = await tx.user.findUnique({ where: { id }, select });
  if (!member) throw new NotFoundError('Membre');
  return member;
}

async function assertCan(actor: Actor, member: StaffRow, action: StaffAction, message: string): Promise<void> {
  if (!(await actionsFor(actor, member)).includes(action)) throw new ForbiddenError(message);
}

async function assertRoleAssignable(tx: Prisma.TransactionClient, actor: Actor, roleId: string): Promise<void> {
  const role = await tx.role.findUnique({ where: { id: roleId } });
  if (!role) throw new NotFoundError('Rôle');
  if (await roleHasPermission(role.name, ADMIN_PERMISSION) && !(await roleHasPermission(actor.role, ADMIN_PERMISSION))) {
    throw new ForbiddenError(`Vous n'avez pas le droit d'attribuer le rôle ${role.name}`);
  }
}

// Comparaison insensible à la casse : « Rivo » et « rivo » seraient indiscernables à la connexion.
// Vérifié ici plutôt que par le P2002 : le driver adapter pg ne dit pas quelle colonne est en conflit.
export async function assertIdentityFree(tx: Prisma.TransactionClient, data: { username?: string; email?: string | null }, exceptId = ''): Promise<void> {
  if (data.username) {
    const taken = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "User" WHERE lower("username") = lower(${data.username}) AND "id" <> ${exceptId} LIMIT 1`;
    if (taken.length) throw new ConflictError("Ce nom d'utilisateur est déjà pris.");
  }
  if (data.email) {
    const taken = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "User" WHERE lower("email") = lower(${data.email}) AND "id" <> ${exceptId} LIMIT 1`;
    if (taken.length) throw new ConflictError('Un compte existe déjà avec cet email.');
  }
}

// Deux administrateurs qui se désactivent l'un l'autre au même instant : le verrou les fait passer
// l'un après l'autre, le second échoue ici.
async function assertAdminRemains(tx: Prisma.TransactionClient): Promise<void> {
  const admins = await tx.user.count({
    where: { status: { not: 'INACTIVE' }, role: { rolePerms: { some: { permission: { key: ADMIN_PERMISSION } } } } },
  });
  if (admins === 0) throw new ConflictError('Impossible : il ne resterait plus aucun administrateur actif.');
}

export async function list(actor: Actor) {
  const members = await prisma.user.findMany({ select, orderBy: { name: 'asc' } });
  return Promise.all(members.map(m => present(actor, m)));
}

export async function listRoles(actor: Actor) {
  const roles = await prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  const isAdmin = await roleHasPermission(actor.role, ADMIN_PERMISSION);
  return Promise.all(roles.map(async r => ({ ...r, assignable: isAdmin || !(await roleHasPermission(r.name, ADMIN_PERMISSION)) })));
}

export async function getById(id: string, actor: Actor) {
  const member = await findMember(prisma, id);
  const openTasks = await prisma.task.count({ where: { assigneeId: id, status: { in: OPEN_TASK_STATUSES } } });
  return { ...(await present(actor, member)), openTasks };
}

export async function create(data: StaffInput, actor: Actor) {
  const hashed = await bcrypt.hash(data.password, 12);
  const member = await prisma.$transaction(async tx => {
    await lockForTransaction(tx, LOCK_KEYS.staff);
    await assertRoleAssignable(tx, actor, data.roleId);
    await assertIdentityFree(tx, data);
    return tx.user.create({ data: { ...data, password: hashed }, select });
  });
  return present(actor, member);
}

export async function update(id: string, data: StaffUpdateInput, actor: Actor) {
  const member = await prisma.$transaction(async tx => {
    await lockForTransaction(tx, LOCK_KEYS.staff);
    const before = await findMember(tx, id);
    await assertCan(actor, before, 'edit', "Vous n'avez pas le droit de modifier ce compte");

    const roleChanged = data.roleId !== undefined && data.roleId !== before.role.id;
    const statusChanged = data.status !== undefined && data.status !== before.status;
    if (roleChanged || statusChanged) {
      if (id === actor.id) throw new ForbiddenError('Impossible de modifier son propre rôle ou statut');
      await assertCan(actor, before, 'assign', "Vous n'avez pas le droit de modifier le rôle ou le statut d'un membre du personnel");
    }
    if (roleChanged) await assertRoleAssignable(tx, actor, data.roleId!);
    await assertIdentityFree(tx, data, id);

    const deactivated = statusChanged && data.status === 'INACTIVE';
    const after = await tx.user.update({
      where: { id }, select,
      data: {
        ...data,
        // Une réactivation ne doit pas rouvrir les anciennes sessions.
        ...(deactivated && { tokenVersion: { increment: 1 }, resetPasswordToken: null, resetPasswordExpires: null }),
      },
    });
    if (deactivated) await tx.staffPushSubscription.deleteMany({ where: { userId: id } });
    if (roleChanged || deactivated) await assertAdminRemains(tx);
    return after;
  });
  return present(actor, member);
}

// Mot de passe provisoire : à changer à la prochaine connexion, sessions ouvertes fermées.
export async function resetPassword(id: string, password: string, actor: Actor): Promise<void> {
  await assertCan(actor, await findMember(prisma, id), 'reset_password',
    id === actor.id ? 'Changez votre mot de passe depuis « Mon compte »' : "Vous n'avez pas le droit de réinitialiser ce mot de passe");
  const hashed = await bcrypt.hash(password, 12);
  await prisma.user.update({
    where: { id },
    data:  { password: hashed, isFirstLogin: true, resetPasswordToken: null, resetPasswordExpires: null, tokenVersion: { increment: 1 } },
  });
}

export async function revokeSessions(id: string, actor: Actor): Promise<void> {
  await assertCan(actor, await findMember(prisma, id), 'revoke_sessions', "Vous n'avez pas le droit de déconnecter ce compte");
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } } }),
    prisma.staffPushSubscription.deleteMany({ where: { userId: id } }),
  ]);
}

export async function remove(id: string, actor: Actor): Promise<void> {
  if (id === actor.id) throw new ConflictError('Impossible de supprimer son propre compte');
  await prisma.$transaction(async tx => {
    await lockForTransaction(tx, LOCK_KEYS.staff);
    const member = await findMember(tx, id);
    if (member.lastLogin) throw new ConflictError('Ce compte a déjà servi : désactivez-le pour garder son historique.');
    await assertCan(actor, member, 'delete', "Vous n'avez pas le droit de supprimer ce compte");
    await tx.user.delete({ where: { id } });
    await assertAdminRemains(tx);
  });
}
