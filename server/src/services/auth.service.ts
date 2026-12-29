import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LOCK_KEYS, lockForTransaction } from '../lib/advisoryLock';
import { assertNotThrottled, clearFailures, recordFailure } from '../lib/loginThrottle';
import { BadRequestError, NotFoundError, UnauthorizedError, ForbiddenError } from '../errors/AppError';
import { LoginInput } from '../validation/auth.schema';
import { AccountUpdateInput, ChangePasswordInput } from '../validation/staff.schema';
import { getPermissionsForRole } from '../lib/permissions';
import { assertIdentityFree } from './staff.service';

type UserWithRole = Prisma.UserGetPayload<{ include: { role: true } }>;

const toAuthUser = async (user: UserWithRole) => ({
  id: user.id, username: user.username, email: user.email, name: user.name,
  role: user.role.name, avatar: user.avatar,
  permissions: await getPermissionsForRole(user.role.name),
});

const signToken = (user: UserWithRole) => jwt.sign(
  { id: user.id, username: user.username, role: user.role.name, v: user.tokenVersion },
  process.env.JWT_SECRET!,
  { expiresIn: process.env.JWT_EXPIRES_IN ?? '7d' } as jwt.SignOptions,
);

// Les claviers de téléphone mettent une majuscule au premier mot : la casse est ignorée, sauf si deux
// anciens comptes ne diffèrent que par elle.
async function findByUsername(username: string): Promise<UserWithRole | null> {
  const name = username.trim();
  const exact = await prisma.user.findUnique({ where: { username: name }, include: { role: true } });
  if (exact) return exact;
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User" WHERE lower("username") = lower(${name}) LIMIT 2`;
  return rows.length === 1 ? prisma.user.findUnique({ where: { id: rows[0].id }, include: { role: true } }) : null;
}

// Compte inexistant : comparer quand même, pour ne pas le révéler par le temps de réponse.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hash(crypto.randomBytes(16).toString('hex'), 12));

export async function login({ username, password }: LoginInput, ip: string) {
  const throttleKey = `${ip}|${username.trim().toLowerCase()}`;
  assertNotThrottled(throttleKey);

  const user = await findByUsername(username);
  const matches = await bcrypt.compare(password, user?.password ?? await getDummyHash());
  if (!user || !matches) {
    recordFailure(throttleKey);
    throw new UnauthorizedError("Nom d'utilisateur ou mot de passe incorrect");
  }
  clearFailures(throttleKey);
  if (user.status === 'INACTIVE') throw new ForbiddenError('Compte désactivé');

  if (user.isFirstLogin) {
    const resetToken = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data:  { resetPasswordToken: resetToken, resetPasswordExpires: new Date(Date.now() + 15 * 60 * 1000), lastLogin: new Date(), lastActiveAt: new Date() },
    });
    return { requiresPasswordChange: true, token: resetToken, user: await toAuthUser(user) };
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLogin: new Date(), lastActiveAt: new Date() } });
  return { requiresPasswordChange: false, token: signToken(user), user: await toAuthUser(user) };
}

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { role: true } });
  if (!user) throw new NotFoundError('Utilisateur');
  return { ...(await toAuthUser(user)), status: user.status };
}

export async function updateMe(userId: string, data: AccountUpdateInput) {
  await prisma.$transaction(async tx => {
    await lockForTransaction(tx, LOCK_KEYS.staff);
    await assertIdentityFree(tx, { email: data.email }, userId);
    await tx.user.update({ where: { id: userId }, data });
  });
  return getMe(userId);
}

// Ferme les sessions des autres appareils ; celui-ci continue avec le jeton renvoyé.
export async function changePassword(userId: string, { currentPassword, newPassword }: ChangePasswordInput) {
  const throttleKey = `password|${userId}`;
  assertNotThrottled(throttleKey);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('Utilisateur');
  // 400 et non 401 : un 401 déconnecterait le client.
  if (!(await bcrypt.compare(currentPassword, user.password))) {
    recordFailure(throttleKey);
    throw new BadRequestError('Mot de passe actuel incorrect');
  }
  clearFailures(throttleKey);
  if (currentPassword === newPassword) throw new BadRequestError("Choisissez un mot de passe différent de l'actuel");
  const updated = await prisma.user.update({
    where: { id: userId },
    data:  { password: await bcrypt.hash(newPassword, 12), tokenVersion: { increment: 1 } },
    include: { role: true },
  });
  return { token: signToken(updated) };
}

async function findByResetToken(token: string): Promise<UserWithRole> {
  const user = await prisma.user.findFirst({
    where: { resetPasswordToken: token, resetPasswordExpires: { gte: new Date() }, status: { not: 'INACTIVE' } },
    include: { role: true },
  });
  if (!user) throw new UnauthorizedError('Token de réinitialisation invalide ou expiré');
  return user;
}

export async function resetPassword(token: string, newPassword: string) {
  const user = await findByResetToken(token);
  if (await bcrypt.compare(newPassword, user.password)) {
    throw new BadRequestError('Choisissez un mot de passe différent du mot de passe provisoire');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await bcrypt.hash(newPassword, 12),
      resetPasswordToken: null, resetPasswordExpires: null, isFirstLogin: false,
      tokenVersion: { increment: 1 },
    },
  });
}

export async function verifyResetToken(token: string) {
  const { id, username, name } = await findByResetToken(token);
  return { isValid: true, user: { id, username, name } };
}
