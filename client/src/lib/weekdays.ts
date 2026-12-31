export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

const MALAGASY = {
  short: ['Alats', 'Tal', 'Alar', 'Alak', 'Zom', 'Sab', 'Alah'],
  long:  ['Alatsinainy', 'Talata', 'Alarobia', 'Alakamisy', 'Zoma', 'Sabotsy', 'Alahady'],
};

// 1 = lundi … 7 = dimanche. Les navigateurs n'ont pas tous les noms de jours en malgache.
function weekdayName(weekday: number, language: string, style: 'short' | 'long'): string {
  if (language.startsWith('mg')) return MALAGASY[style][weekday - 1];
  // Le 1er janvier 2024 est un lundi.
  return new Intl.DateTimeFormat(language, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, weekday)));
}

export const weekdayLong  = (weekday: number, language: string) => weekdayName(weekday, language, 'long');
export const weekdayShort = (weekday: number, language: string) => weekdayName(weekday, language, 'short');
