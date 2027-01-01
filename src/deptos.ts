import { metrosEntre, type Grafo, type Punto, type Viaje } from "./grafo";

export const TIPOS = ["colegio", "supermercado", "mall", "gimnasio", "farmacia"] as const;
export type Tipo = (typeof TIPOS)[number];
export type Servicio = Punto & { tipo: Tipo; nombre: string };

export type Destino = Punto & { id: string; nombre: string; viajes: number };

export type Depto = Punto & {
  id: string;
  nombre: string;
  url: string;
  arriendo: number;
  gastos: number;
  dormitorios: number;
  banos: number;
  m2: number;
  ejemplo?: boolean;
};

export type Cercano = { servicio: Servicio; minutos: number };
export type Evaluado = Depto & {
  costo: number;
  nodo: number;
  /** Minutos a cada destino, en el mismo orden. */
  minutos: number[];
  peor: number;
  horasSemana: number;
  cerca: Partial<Record<Tipo, Cercano>>;
};

export type Filtros = {
  maxCosto: number;
  minDormitorios: number;
  maxMinutos: number;
  tipos: Tipo[];
  exigirCerca: boolean;
  maxPie: number;
};
export type Orden = "equilibrio" | "costo" | "tiempo";

// Las calles no son rectas: el recorrido a pie suele ser un 30 % más largo.
const MINUTOS_POR_METRO = 1.3 / (4800 / 60);

export function minutosAPie(a: Punto, b: Punto): number {
  return metrosEntre(a, b) * MINUTOS_POR_METRO;
}

export function masCercanos(punto: Punto, servicios: Servicio[]): Evaluado["cerca"] {
  const cerca: Evaluado["cerca"] = {};
  for (const servicio of servicios) {
    const minutos = minutosAPie(punto, servicio);
    const actual = cerca[servicio.tipo];
    if (!actual || minutos < actual.minutos) cerca[servicio.tipo] = { servicio, minutos };
  }
  return cerca;
}

export function evaluar(
  deptos: Depto[],
  grafo: Grafo,
  destinos: Destino[],
  viajes: Viaje[],
  servicios: Servicio[],
): Evaluado[] {
  return deptos.map((depto) => {
    const { nodo, metros } = grafo.masCercano(depto);
    const acceso = metros * MINUTOS_POR_METRO;
    const minutos = viajes.map((viaje) => viaje.segundos[nodo] / 60 + acceso);
    return {
      ...depto,
      nodo,
      minutos,
      costo: depto.arriendo + depto.gastos,
      peor: Math.max(0, ...minutos),
      horasSemana: minutos.reduce((t, m, i) => t + (m * destinos[i].viajes) / 60, 0),
      cerca: masCercanos(depto, servicios),
    };
  });
}

export function cumple(d: Evaluado, f: Filtros): boolean {
  return (
    d.costo <= f.maxCosto &&
    d.dormitorios >= f.minDormitorios &&
    d.peor <= f.maxMinutos &&
    (!f.exigirCerca || f.tipos.every((t) => (d.cerca[t]?.minutos ?? Infinity) <= f.maxPie))
  );
}

/** "equilibrio" da el mismo peso a pagar menos y a viajar menos. */
export function ordenar(deptos: Evaluado[], orden: Orden): Evaluado[] {
  const escala = (valor: (d: Evaluado) => number) => {
    const valores = deptos.map(valor).filter(Number.isFinite);
    const min = Math.min(...valores);
    const rango = Math.max(...valores) - min || 1;
    return (d: Evaluado) => (valor(d) - min) / rango;
  };
  const costo = escala((d) => d.costo);
  const tiempo = escala((d) => d.horasSemana);
  const puntaje = {
    costo,
    tiempo,
    equilibrio: (d: Evaluado) => costo(d) + tiempo(d),
  }[orden];
  return deptos.toSorted((a, b) => puntaje(a) - puntaje(b));
}
