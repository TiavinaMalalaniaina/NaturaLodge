import { businessDateOf, fromDbDate, toDbDate } from '../../src/lib/businessDay';

export const today = () => businessDateOf(new Date());
export const addDaysTo = (day: string, n: number) => fromDbDate(new Date(toDbDate(day).getTime() + n * 86_400_000));
