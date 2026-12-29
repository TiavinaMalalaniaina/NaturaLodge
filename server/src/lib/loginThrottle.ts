import { TooManyRequestsError } from '../errors/AppError';

// En mémoire : une seule instance du serveur (comme les limites de websiteAuth.service.ts).
const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000;

const failures = new Map<string, { count: number; until: number }>();

export function assertNotThrottled(key: string): void {
  const entry = failures.get(key);
  if (!entry) return;
  if (entry.until <= Date.now()) { failures.delete(key); return; }
  if (entry.count >= MAX_FAILURES) throw new TooManyRequestsError('Trop de tentatives. Réessayez dans 15 minutes.');
}

export function recordFailure(key: string): void {
  const now = Date.now();
  if (failures.size >= MAX_KEYS) {
    for (const [k, entry] of failures) if (entry.until <= now) failures.delete(k);
    // Toujours pleine : la plus ancienne entrée laisse sa place.
    if (failures.size >= MAX_KEYS) failures.delete(failures.keys().next().value!);
  }
  const entry = failures.get(key);
  failures.set(key, { count: entry && entry.until > now ? entry.count + 1 : 1, until: now + WINDOW_MS });
}

export function clearFailures(key: string): void {
  failures.delete(key);
}
