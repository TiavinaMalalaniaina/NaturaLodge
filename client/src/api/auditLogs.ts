import { api } from './client';

export type AuditTargetType =
  | 'booking' | 'invoice' | 'guest' | 'room' | 'roomType' | 'roomFeature' | 'extra' | 'user' | 'role' | 'task' | 'taskTemplate'
  | 'account' | 'expense' | 'expenseCategory' | 'inventoryItem' | 'inventoryCategory' | 'inventoryCount'
  | 'cashClosing' | 'websiteRequest';

export interface AuditLogEntry {
  id:           string;
  userId:       string | null;
  user:         { id: string; name: string; role: string } | null;
  method:       string;
  path:         string;
  resourceType: string | null;
  resourceId:   string | null;
  statusCode:   number;
  body:         Record<string, unknown> | null;
  /** Raison d'un refus, telle qu'affichée à la personne ; null sur les lignes anciennes. */
  error:        string | null;
  createdAt:    string;
  /** Clé de `auditLog.actions.*` ; null si l'action n'est pas connue. */
  action:       string | null;
  target:       { type: AuditTargetType; id: string; label: string | null; exists: boolean } | null;
  /** Éléments désignés par l'adresse en plus de la cible (id). */
  params:       Record<string, string>;
  /** Nom de chaque élément cité, par id. */
  labels:       Record<string, string>;
}

export interface AuditLogsList {
  data: AuditLogEntry[];
  meta: {
    total:       number;
    page:        number;
    limit:       number;
    totalPages:  number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

export interface AuditLogsParams {
  page?:         number;
  limit?:        number;
  userId?:       string;
  resourceType?: string;
  failed?:       boolean;
  dateFrom?:     string;
  dateTo?:       string;
}

export const fetchAuditLogs = async (params?: AuditLogsParams): Promise<AuditLogsList> => {
  const { data } = await api.get<AuditLogsList>('/audit-logs', { params });
  return data;
};

export const fetchAuditLogResourceTypes = async (): Promise<string[]> => {
  const { data } = await api.get<string[]>('/audit-logs/resource-types');
  return data;
};

export const fetchAuditLogAuthors = async (): Promise<{ id: string; name: string }[]> => {
  const { data } = await api.get<{ id: string; name: string }[]>('/audit-logs/users');
  return data;
};
