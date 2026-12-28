/** The addresses of the agenda. */
export const dayAddress = (date: string, today: string) => (date === today ? "#agenda" : `#agenda/dia/${date}`);
export const weekAddress = (date: string) => `#agenda/semana/${date}`;
/** The form, on that day unless it is today. */
export const newAddress = (date: string, today: string) => (date === today ? "#cita-nueva" : `#cita-nueva/${date}`);
export const UNREADABLE = (n: number) =>
  n === 1 ? "No se pudo leer una cita. No se borró: sigue guardada." : `No se pudieron leer ${n} citas. No se borraron: siguen guardadas.`;
