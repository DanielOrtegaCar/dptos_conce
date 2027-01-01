import type { Depto, Destino } from "./deptos";

export const DESTINOS: Destino[] = [
  {
    id: "udec",
    nombre: "Universidad de Concepción",
    viajes: 5,
    lat: -36.8295,
    lon: -73.0355,
  },
  {
    id: "plaza",
    nombre: "Plaza de la Independencia",
    viajes: 2,
    lat: -36.82708,
    lon: -73.05023,
  },
];

// Departamentos inventados: los precios no son de avisos reales.
const filas: [string, number, number, number, number, number, number, number][] = [
  ["Centro", 420_000, 75_000, 2, 1, 48, -36.8235, -73.0475],
  ["Barrio universitario", 380_000, 60_000, 1, 1, 34, -36.8245, -73.0385],
  ["Collao", 350_000, 50_000, 2, 1, 50, -36.8165, -73.0175],
  ["Lomas de San Andrés", 520_000, 80_000, 3, 2, 72, -36.7945, -73.0605],
  ["San Pedro de la Paz", 450_000, 65_000, 3, 2, 68, -36.8435, -73.1035],
  ["Hualpén", 330_000, 45_000, 2, 1, 52, -36.7845, -73.0905],
  ["Talcahuano", 300_000, 40_000, 2, 1, 50, -36.7245, -73.1125],
  ["Chiguayante", 310_000, 40_000, 2, 1, 54, -36.9135, -73.0265],
];
export const DEPTOS: Depto[] = filas.map(
  ([barrio, arriendo, gastos, dormitorios, banos, m2, lat, lon], i) => ({
    id: `ejemplo-${i}`,
    nombre: `Ejemplo en ${barrio}`,
    url: "",
    arriendo,
    gastos,
    dormitorios,
    banos,
    m2,
    lat,
    lon,
    ejemplo: true,
  }),
);
