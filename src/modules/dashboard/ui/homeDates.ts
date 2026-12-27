const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** «Diciembre», from a civil date YYYY-MM-DD. */
export const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1] ?? '';

/** «5 dic 2026», with no-break spaces: it stays on one line. With the year: something overdue can be from a previous one. */
export const shortDate = (date: string) =>
  `${Number(date.slice(8, 10))}\u00a0${monthName(date).slice(0, 3).toLowerCase()}\u00a0${date.slice(0, 4)}`;
