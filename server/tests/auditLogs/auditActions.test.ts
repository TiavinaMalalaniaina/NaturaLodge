import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { AUDIT_ACTION_KEYS, describeRequest } from '../../src/lib/auditActions';

interface Layer {
  name:    string;
  regexp:  RegExp;
  handle:  { stack?: Layer[] };
  route?:  { path: string; methods: Record<string, boolean> };
}

const MUTATING = ['post', 'patch', 'put', 'delete'];

// Express 4 ne garde que l'expression régulière du point de montage : ^\/api\/auth\/?(?=\/|$)
const mountPath = (layer: Layer) => layer.regexp.source.replace(/^\^/, '').replace(/\\\/\?\(\?=.*$/, '').replace(/\\\//g, '/').replace(/\\-/g, '-');

function mutatingRoutes(): { method: string; path: string }[] {
  const stack = (app as unknown as { _router: { stack: Layer[] } })._router.stack;
  return stack.filter(l => l.name === 'router').flatMap(router => (router.handle.stack ?? []).flatMap(({ route }) => !route ? []
    : MUTATING.filter(m => route.methods[m]).map(m => ({
      method: m.toUpperCase(),
      path:   (mountPath(router) + route.path).replace(/\/$/, '').replace(/:\w+/g, 'cmt3d7goo0001gkrk1i42nf96'),
    }))));
}

describe('Libellés du journal d’audit', () => {
  it('chaque route qui modifie des données a son libellé', () => {
    const routes = mutatingRoutes();
    expect(routes.length).toBeGreaterThan(80);
    const missing = routes.filter(r => !describeRequest({ ...r, body: {}, resourceId: null }).action).map(r => `${r.method} ${r.path}`);
    expect(missing).toEqual([]);
  });

  it.each(['fr', 'en', 'mg'])('chaque action est traduite (%s)', lng => {
    const file = resolve(__dirname, `../../../client/src/locales/${lng}.json`);
    const { auditLog } = JSON.parse(readFileSync(file, 'utf8')) as { auditLog: { actions: Record<string, string> } };
    expect(AUDIT_ACTION_KEYS.filter(key => !auditLog.actions[key])).toEqual([]);
  });

  it('précise l’action selon ce qui a été demandé', () => {
    const status = (body: unknown) => describeRequest({ method: 'PATCH', path: '/api/bookings/b1/status', body, resourceId: 'b1' }).action;
    expect(status({ status: 'CHECKED_OUT' })).toBe('booking_check_out');
    expect(status({ status: 'CANCELLED' })).toBe('booking_cancel');
    expect(status(null)).toBe('booking_status');
  });

  it('distingue une route fixe de sa voisine à paramètre', () => {
    expect(describeRequest({ method: 'POST', path: '/api/tasks/complete', body: { ids: ['t1'] }, resourceId: null }))
      .toMatchObject({ action: 'task_complete_many', target: null, refs: [{ type: 'task', id: 't1' }] });
  });

  it('accepte une requête inconnue ou un corps inattendu', () => {
    expect(describeRequest({ method: 'POST', path: '/api/nope', body: [1, null, 'x'], resourceId: null }))
      .toEqual({ action: null, target: null, params: {}, refs: [] });
  });
});
