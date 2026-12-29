import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { AuthRequest } from './auth';
import { createsTarget, describeRequest } from '../lib/auditActions';
import { loadLabels } from '../lib/auditLabels';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
const SENSITIVE_KEYS = new Set(['password', 'newPassword', 'currentPassword', 'token']);

function sanitizeBody(body: unknown): unknown {
  // Un fichier envoyé tel quel (preuve de paiement) serait recopié octet par octet.
  if (!body || typeof body !== 'object' || Buffer.isBuffer(body)) return null;
  return redact(body);
}

// À tous les niveaux : un mot de passe imbriqué doit être masqué aussi.
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, SENSITIVE_KEYS.has(key) ? '[REDACTED]' : redact(v)]));
}

// Un segment ressemble à un id cuid() (ex: "cmt3d7goo0001gkrk1i42nf96") plutôt qu'à un mot-clé de
// route (ex: "generate", "status") — évite d'entretenir une liste d'exclusion de verbes d'URL.
const CUID_PATTERN = /^c[a-z0-9]{20,}$/i;

function parseResource(path: string): { resourceType: string | null; resourceId: string | null } {
  const segments = path.split('?')[0].replace(/^\/api\//, '').split('/').filter(Boolean);
  const resourceType = segments[0] ?? null;
  const resourceId = segments.slice(1).find(s => CUID_PATTERN.test(s)) ?? null;
  return { resourceType, resourceId };
}

const MAX_ERROR = 500;

interface Outcome { createdId: string | null; loginUserId: string | null; error: string | null }

// Lit dans la réponse ce que la requête ne dit pas : l'élément créé, le compte qui vient de se
// connecter, la raison d'un refus.
function readOutcome(req: Request, res: Response): Outcome {
  const outcome: Outcome = { createdId: null, loginUserId: null, error: null };
  const path = req.originalUrl;
  const sendJson = res.json.bind(res);

  res.json = (payload: unknown) => {
    if (payload && typeof payload === 'object') {
      const { id, user, error } = payload as { id?: unknown; user?: { id?: unknown }; error?: unknown };
      if (res.statusCode >= 400) {
        if (typeof error === 'string') outcome.error = error.slice(0, MAX_ERROR);
      } else {
        if (typeof id === 'string' && createsTarget(req.method, path)) outcome.createdId = id;
        if (path.split('?')[0] === '/api/auth/login' && typeof user?.id === 'string') outcome.loginUserId = user.id;
      }
    }
    return sendJson(payload);
  };
  return outcome;
}

async function writeEntry(req: Request, res: Response, outcome: Outcome, labelsBefore: Record<string, string>): Promise<void> {
  const { resourceType, resourceId: pathId } = parseResource(req.originalUrl);
  const resourceId = pathId ?? outcome.createdId;
  const body = sanitizeBody(req.body);

  const { refs } = describeRequest({ method: req.method, path: req.originalUrl, body, resourceId });
  // Un nom introuvable ne doit pas faire perdre la ligne du journal.
  const labelsAfter = res.statusCode === 401 ? {} : await loadLabels(refs).catch(() => ({}));
  const labels = { ...labelsBefore, ...labelsAfter };

  await prisma.auditLog.create({
    data: {
      userId:     (req as AuthRequest).user?.id ?? outcome.loginUserId,
      method:     req.method,
      path:       req.originalUrl,
      resourceType,
      resourceId,
      statusCode: res.statusCode,
      body:       body as Prisma.InputJsonValue ?? undefined,
      labels:     Object.keys(labels).length ? labels : undefined,
      error:      outcome.error,
    },
  });
}

// Capture générique de toute requête mutante — voir le commentaire sur le modèle AuditLog dans
// schema.prisma. Écrit après la réponse (`res.on('finish')`) pour ne jamais ralentir ni faire
// échouer la requête réelle si l'écriture d'audit elle-même échoue.
export function auditLogger(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) { next(); return; }

  const outcome = readOutcome(req, res);
  let labelsBefore: Record<string, string> = {};
  res.on('finish', () => {
    writeEntry(req, res, outcome, labelsBefore).catch(err => logger.error({ err }, 'audit_log_failed'));
  });

  if (req.method !== 'DELETE') { next(); return; }

  // Après une suppression, il serait trop tard pour lire le nom de ce qui a disparu.
  const { refs } = describeRequest({ method: req.method, path: req.originalUrl, body: null, resourceId: null });
  loadLabels(refs)
    .then(labels => { labelsBefore = labels; }, err => logger.warn({ err }, 'audit_labels_failed'))
    .then(() => next());
}
