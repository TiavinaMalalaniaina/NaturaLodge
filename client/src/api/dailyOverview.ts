import { api } from './client';
import type { EffectiveStatus, PaymentStatus } from './bookings';

export interface DailyStay {
  id:              string;
  guest:           { id: string; name: string };
  rooms:           string[];
  arrival:         string;
  departure:       string;
  effectiveStatus: EffectiveStatus;
  paymentStatus:   PaymentStatus;
}

export interface DailyWeekDay { date: string; takenRooms: number; arrivals: number; departures: number }

export interface DailyAccount {
  id: string; code: string; name: string;
  opening: number; totalIn: number; totalOut: number;
  /** Virements reçus moins virements émis. */
  transfers: number;
  closing: number;
}

export interface DailyExpense {
  id: string; description: string; amount: number;
  category: { id: string; name: string };
  paidFrom: { id: string; code: string; name: string };
}

/** Une partie vaut null quand le rôle n'a pas la permission de la voir. */
export interface DailyOverview {
  date:  string;
  today: string;
  reservations: {
    totalRooms: number; takenRooms: number;
    arrivals: DailyStay[]; departures: DailyStay[]; staying: DailyStay[];
    week: DailyWeekDay[];
  } | null;
  treasury: { isFuture: boolean; accounts: DailyAccount[] } | null;
  expenses: { items: DailyExpense[]; total: number } | null;
}

export const fetchDailyOverview = async (date?: string): Promise<DailyOverview> => {
  const { data } = await api.get<DailyOverview>('/daily-overview', { params: { date } });
  return data;
};
