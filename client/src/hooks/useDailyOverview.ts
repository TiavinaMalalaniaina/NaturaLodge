import { useQuery } from '@tanstack/react-query';
import { fetchDailyOverview } from '../api/dailyOverview';

// Réunit réservations, trésorerie et dépenses : plutôt que d'être invalidé par chacune de leurs
// mutations, l'état est relu à chaque ouverture de la page, puis chaque minute.
export function useDailyOverview(date?: string) {
  return useQuery({
    queryKey: ['daily-overview', date ?? 'today'],
    queryFn:  () => fetchDailyOverview(date),
    placeholderData: (prev) => prev,
    staleTime: 0,
    refetchInterval: 60_000,
  });
}
