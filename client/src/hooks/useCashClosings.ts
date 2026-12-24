import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CashClosing, countCashClosing, fetchCashClosing, fetchCashDailyReport, openCashClosing,
  recountCashClosing, submitCashClosing, validateCashClosing,
} from '../api/cashClosings';
import { CASH_ACCOUNTS_KEY, LEDGER_ENTRIES_KEY } from './useLedger';

export const CASH_CLOSINGS_KEY = ['cash-closings'] as const;

export function useCashDailyReport(date?: string) {
  return useQuery({
    queryKey: [...CASH_CLOSINGS_KEY, 'daily', date ?? 'today'],
    queryFn:  () => fetchCashDailyReport(date),
  });
}

export function useCashClosing(id: string) {
  return useQuery({
    queryKey: [...CASH_CLOSINGS_KEY, id],
    queryFn:  () => fetchCashClosing(id),
    enabled:  !!id,
  });
}

// La validation passe une écriture d'écart : soldes de trésorerie et grand livre à rafraîchir.
function useClosingMutation<TArgs>(mutationFn: (args: TArgs) => Promise<CashClosing>, touchesLedger = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (closing) => {
      qc.setQueryData([...CASH_CLOSINGS_KEY, closing.id], closing);
      qc.invalidateQueries({ queryKey: CASH_CLOSINGS_KEY });
      if (touchesLedger) {
        qc.invalidateQueries({ queryKey: CASH_ACCOUNTS_KEY });
        qc.invalidateQueries({ queryKey: LEDGER_ENTRIES_KEY });
      }
    },
  });
}

export const useOpenCashClosing     = () => useClosingMutation(openCashClosing);
export const useCountCashClosing    = () => useClosingMutation(countCashClosing);
export const useSubmitCashClosing   = () => useClosingMutation(submitCashClosing);
export const useRecountCashClosing  = () => useClosingMutation(recountCashClosing);
export const useValidateCashClosing = () => useClosingMutation(validateCashClosing, true);
