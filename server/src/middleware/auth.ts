import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';

export interface AuthRequest extends Request {
  user?: { id: string; username: string; role: string };
}

const ACTIVITY_INTERVAL_MS = 5 * 60 * 1000;
// Interrogée par le client même onglet en arrière-plan (WebsiteEventsWatcher) : ne prouve aucune utilisation.
const BACKGROUND_PATH = '/api/website-requests/events';

// Une écriture au plus par intervalle et par compte ; un échec ne doit pas bloquer la requête.
async function recordActivity(id: string, lastActiveAt: Date | null): Promise<void> {
  const threshold = new Date(Date.now() - ACTIVITY_INTERVAL_MS);
  if (lastActiveAt && lastActiveAt > threshold) return;
  try {
    await prisma.user.updateMany({
      where: { id, OR: [{ lastActiveAt: null }, { lastActiveAt: { lte: threshold } }] },
      data:  { lastActiveAt: new Date() },
    });
  } catch (err) {
    logger.error({ err }, 'Échec de l’enregistrement de la dernière activité');
  }
}

// Le jeton ne sert qu'à identifier le compte. Statut, rôle et version de session sont relus en base à
// chaque requête : une désactivation ou un changement de rôle prend effet tout de suite.
export async function authenticate(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token manquant' });
    return;
  }

  let payload: { id: string; v?: number };
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET!) as { id: string; v?: number };
  } catch {
    res.status(401).json({ error: 'Token invalide ou expiré' });
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where:  { id: payload.id },
      select: { id: true, username: true, status: true, tokenVersion: true, lastActiveAt: true, role: { select: { name: true } } },
    });
    // Jeton émis avant l'ajout de `v` : équivaut à la version 0.
    if (!user || user.status === 'INACTIVE' || user.tokenVersion !== (payload.v ?? 0)) {
      res.status(401).json({ error: 'Session terminée' });
      return;
    }
    req.user = { id: user.id, username: user.username, role: user.role.name };
    if (!req.originalUrl.startsWith(BACKGROUND_PATH)) await recordActivity(user.id, user.lastActiveAt);
    next();
  } catch (err) {
    next(err);
  }
}
