// Journée de l'hôtel (Madagascar, UTC+3 sans heure d'été), pas celle du serveur (UTC en
// conteneur) : un encaissement à 1 h du matin heure locale appartient à ce jour-là, pas à la veille.

export const HOTEL_TIME_ZONE = 'Indian/Antananarivo';
const HOTEL_UTC_OFFSET = '+03:00';

// 'AAAA-MM-JJ' de la journée locale contenant `instant`.
export function businessDateOf(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: HOTEL_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(instant);
}

// Bornes [début, fin[ de la journée locale `date` ('AAAA-MM-JJ'), en instants UTC.
export function businessDayBounds(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00${HOTEL_UTC_OFFSET}`);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

// Valeur d'une colonne Postgres DATE pour la journée `date` (Prisma la lit/écrit à minuit UTC).
export function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function fromDbDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
