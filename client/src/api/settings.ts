import { api } from './client';

export interface HotelSettings {
  // Taux de TVA (%) de la facture de séjour créée avec chaque réservation.
  defaultTaxRate: number;
  // Équipe qui reçoit les tâches de ménage ; null = non attribuées.
  cleaningRoleId: string | null;
}

export const fetchSettings = async (): Promise<HotelSettings> => {
  const { data } = await api.get<HotelSettings>('/settings');
  return data;
};

export const updateSettings = async (payload: Partial<HotelSettings>): Promise<HotelSettings> => {
  const { data } = await api.patch<HotelSettings>('/settings', payload);
  return data;
};
