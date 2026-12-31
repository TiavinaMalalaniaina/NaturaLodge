import { api } from './client';

export type CashClosingStatus = 'draft' | 'submitted' | 'validated';
export type CashClosingSource = 'app' | 'import';
export type MovementNature =
  | 'PAYMENT_IN' | 'REFUND' | 'PAYMENT_VOID' | 'EXPENSE' | 'EXPENSE_VOID' | 'TRANSFER_IN' | 'TRANSFER_OUT'
  | 'CONTRIBUTION' | 'MANUAL' | 'CASH_ADJUSTMENT' | 'OTHER';

export interface CashAccountRef { id: string; code: string; name: string }
export interface StaffRef { id: string; name: string }

export interface DeclaredLine {
  id:        string;
  direction: 'RECEIPT' | 'EXPENSE' | 'HANDOVER';
  kind:      string;
  label:     string;
  amount:    number | null;
  rooms:     string[];
}

export interface MovementGroup { nature: MovementNature; totalIn: number; totalOut: number; count: number }

export interface Movement {
  id:        string;
  date:      string;
  number:    string;
  nature:    MovementNature;
  memo:      string | null;
  postedBy:  StaffRef | null;
  amountIn:  number;
  amountOut: number;
}

export interface CashClosing {
  id:                string;
  number:            string;
  source:            CashClosingSource;
  status:            CashClosingStatus;
  account:           CashAccountRef;
  businessDate:      string;
  periodStart:       string | null;
  cutoffAt:          string | null;
  countedBalance:    number | null;
  comment:           string | null;
  countedBy:         StaffRef | null;
  validatedBy:       StaffRef | null;
  validatedAt:       string | null;
  adjustmentEntryId: string | null;
  importWarnings:    string[];
  declaredLines:     DeclaredLine[];
  figuresHidden:     boolean;
  openingBalance:    number | null;
  totalIn:           number | null;
  totalOut:          number | null;
  expectedBalance:   number | null;
  difference:        number | null;
  drift:             number | null;
  groups:            MovementGroup[];
  movements:         Movement[];
}

export interface CashDailyRow {
  account:         CashAccountRef;
  closing:         CashClosing | null;
  endOfDayBalance: number | null;
}

export interface CashDailyReport {
  date:           string;
  today:          string;
  canViewReports: boolean;
  rows:           CashDailyRow[];
}

type RawClosing = Omit<CashClosing, 'status' | 'source'> & { status: string; source: string };

const normalize = (raw: RawClosing): CashClosing => ({
  ...raw,
  status: raw.status.toLowerCase() as CashClosingStatus,
  source: raw.source.toLowerCase() as CashClosingSource,
});

export const fetchCashDailyReport = async (date?: string): Promise<CashDailyReport> => {
  const { data } = await api.get<Omit<CashDailyReport, 'rows'> & { rows: (Omit<CashDailyRow, 'closing'> & { closing: RawClosing | null })[] }>(
    '/cash-closings/daily', { params: date ? { date } : {} },
  );
  return { ...data, rows: data.rows.map(r => ({ ...r, closing: r.closing ? normalize(r.closing) : null })) };
};

export const fetchCashClosing = async (id: string): Promise<CashClosing> =>
  normalize((await api.get<RawClosing>(`/cash-closings/${id}`)).data);

export const openCashClosing = async (accountId: string): Promise<CashClosing> =>
  normalize((await api.post<RawClosing>('/cash-closings', { accountId })).data);

export const countCashClosing = async ({ id, countedBalance }: { id: string; countedBalance: number }): Promise<CashClosing> =>
  normalize((await api.put<RawClosing>(`/cash-closings/${id}/count`, { countedBalance })).data);

export const submitCashClosing = async ({ id, comment }: { id: string; comment?: string }): Promise<CashClosing> =>
  normalize((await api.post<RawClosing>(`/cash-closings/${id}/submit`, comment ? { comment } : {})).data);

export const recountCashClosing = async (id: string): Promise<CashClosing> =>
  normalize((await api.post<RawClosing>(`/cash-closings/${id}/recount`)).data);

export const validateCashClosing = async (id: string): Promise<CashClosing> =>
  normalize((await api.post<RawClosing>(`/cash-closings/${id}/validate`)).data);
