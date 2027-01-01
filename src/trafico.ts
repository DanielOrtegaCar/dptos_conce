// Modelo de tráfico para un día laboral en Concepción. Son estimaciones editables,
// no mediciones: no existe una fuente abierta con el tráfico real de la ciudad.

export type Clase =
  "autopista" | "troncal" | "primaria" | "secundaria" | "terciaria" | "local" | "puente";

/** Congestión por hora, de 0 (libre) a 1 (peor momento del día). */
export const CONGESTION = [
  0, 0, 0, 0, 0, 0.05, 0.35, 0.95, 1, 0.6, 0.4, 0.4, 0.5, 0.65, 0.6, 0.45, 0.5, 0.75, 1,
  0.9, 0.5, 0.25, 0.1, 0,
];

/** Cuánto empeora cada tipo de calle en el peor momento: 1,2 = tarda 120 % más. */
const SENSIBILIDAD: Record<Clase, number> = {
  autopista: 0.8,
  troncal: 1.2,
  primaria: 1.2,
  secundaria: 1,
  terciaria: 0.6,
  local: 0.3,
  puente: 1.8,
};

/** Multiplicador del tiempo de viaje en auto. */
export function factorTrafico(clase: Clase, hora: number): number {
  return 1 + (CONGESTION[hora] ?? 0) * SENSIBILIDAD[clase];
}
