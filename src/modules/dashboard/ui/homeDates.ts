const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** «Diciembre», from a civil date YYYY-MM-DD. */
export const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1] ?? '';

/** «5 dic», with a no-break space: the day and the month stay on the same line. */
export const shortDate = (date: string) => `${Number(date.slice(8, 10))}\u00a0${monthName(date).slice(0, 3).toLowerCase()}`;
