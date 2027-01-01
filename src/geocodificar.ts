import type { Punto } from "./grafo";

// Nominatim permite como máximo una consulta por segundo.
const PAUSA = 1100;
let turno = Promise.resolve();

/** Ubica una dirección del Gran Concepción, o devuelve null si no aparece. */
export async function buscarDireccion(direccion: string): Promise<Punto | null> {
  const anterior = turno;
  turno = anterior.then(() => new Promise((listo) => setTimeout(listo, PAUSA)));
  await anterior;
  const consulta = new URLSearchParams({
    q: direccion,
    format: "jsonv2",
    limit: "1",
    countrycodes: "cl",
    viewbox: "-73.18,-36.69,-72.93,-36.95",
    bounded: "1",
  });
  const respuesta = await fetch(`https://nominatim.openstreetmap.org/search?${consulta}`);
  if (!respuesta.ok) throw new Error(`Nominatim respondió ${respuesta.status}`);
  const [lugar] = (await respuesta.json()) as { lat: string; lon: string }[];
  return lugar ? { lat: Number(lugar.lat), lon: Number(lugar.lon) } : null;
}
