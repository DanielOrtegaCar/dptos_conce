import { factorTrafico, type Clase } from "./trafico";

export type Modo = "auto" | "bici" | "pie";
export type Sentido = "ida" | "vuelta";
export type Punto = { lat: number; lon: number };

/** [nodo a, nodo b, clase, km/h, una vía, metros, puntos intermedios lat/lon] */
export type AristaDatos = [number, number, number, number, 0 | 1, number, number[]];
export type RedDatos = {
  fecha: string;
  clases: Clase[];
  nodos: [number, number][];
  aristas: AristaDatos[];
};

export type Viaje = {
  /** Segundos entre cada nodo y el destino; Infinity si no hay ruta. */
  segundos: Float64Array;
  /** Arista por la que se sigue hacia el destino; -1 si no hay. */
  siguiente: Int32Array;
  destino: number;
};

const METROS_POR_GRADO = 111_320;
const KMH: Record<"bici" | "pie", number> = { bici: 15, pie: 4.8 };

export function metrosEntre(a: Punto, b: Punto): number {
  const x = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  return Math.hypot(x, b.lat - a.lat) * METROS_POR_GRADO;
}

/** Cola de prioridad mínima. */
class Monticulo {
  private nodos: number[] = [];
  private costos: number[] = [];

  get vacio() {
    return this.nodos.length === 0;
  }

  agregar(nodo: number, costo: number) {
    let i = this.nodos.length;
    while (i > 0) {
      const padre = (i - 1) >> 1;
      if (this.costos[padre] <= costo) break;
      this.nodos[i] = this.nodos[padre];
      this.costos[i] = this.costos[padre];
      i = padre;
    }
    this.nodos[i] = nodo;
    this.costos[i] = costo;
  }

  sacar(): [number, number] {
    const resultado: [number, number] = [this.nodos[0], this.costos[0]];
    const nodo = this.nodos.pop()!;
    const costo = this.costos.pop()!;
    const largo = this.nodos.length;
    if (largo > 0) {
      let i = 0;
      for (;;) {
        let hijo = 2 * i + 1;
        if (hijo >= largo) break;
        if (hijo + 1 < largo && this.costos[hijo + 1] < this.costos[hijo]) hijo++;
        if (this.costos[hijo] >= costo) break;
        this.nodos[i] = this.nodos[hijo];
        this.costos[i] = this.costos[hijo];
        i = hijo;
      }
      this.nodos[i] = nodo;
      this.costos[i] = costo;
    }
    return resultado;
  }
}

export class Grafo {
  /** Aristas que tocan cada nodo, agrupadas: las de n van de inicio[n] a inicio[n+1]. */
  private inicio: Int32Array;
  private incidentes: Int32Array;

  constructor(readonly datos: RedDatos) {
    const { nodos, aristas } = datos;
    this.inicio = new Int32Array(nodos.length + 1);
    for (const [a, b] of aristas) {
      this.inicio[a + 1]++;
      this.inicio[b + 1]++;
    }
    for (let i = 0; i < nodos.length; i++) this.inicio[i + 1] += this.inicio[i];
    const posicion = this.inicio.slice();
    this.incidentes = new Int32Array(aristas.length * 2);
    aristas.forEach(([a, b], i) => {
      this.incidentes[posicion[a]++] = i;
      this.incidentes[posicion[b]++] = i;
    });
  }

  clase(arista: number): Clase {
    return this.datos.clases[this.datos.aristas[arista][2]];
  }

  /** Segundos para recorrer una arista, o Infinity si el modo no puede usarla. */
  costo(arista: number, modo: Modo, hora: number): number {
    const [, , , kmh, , metros] = this.datos.aristas[arista];
    const clase = this.clase(arista);
    if (modo === "auto") return (metros / kmh) * 3.6 * factorTrafico(clase, hora);
    if (clase === "autopista") return Infinity;
    return (metros / KMH[modo]) * 3.6;
  }

  /** Cruce más cercano al que se puede llegar por una calle que no sea autopista. */
  masCercano(punto: Punto): { nodo: number; metros: number } {
    let nodo = -1;
    let metros = Infinity;
    this.datos.nodos.forEach(([lat, lon], i) => {
      const distancia = metrosEntre(punto, { lat, lon });
      if (distancia < metros && this.tieneCalle(i)) {
        nodo = i;
        metros = distancia;
      }
    });
    return { nodo, metros };
  }

  private tieneCalle(nodo: number): boolean {
    for (let k = this.inicio[nodo]; k < this.inicio[nodo + 1]; k++) {
      if (this.clase(this.incidentes[k]) !== "autopista") return true;
    }
    return false;
  }

  /**
   * Dijkstra desde el destino hacia toda la ciudad. En la "ida" se recorren las
   * calles al revés, para obtener cuánto tarda cada lugar en llegar al destino.
   */
  calcular(destino: number, modo: Modo, hora: number, sentido: Sentido): Viaje {
    const { nodos, aristas } = this.datos;
    const segundos = new Float64Array(nodos.length).fill(Infinity);
    const siguiente = new Int32Array(nodos.length).fill(-1);
    const costos = aristas.map((_, i) => this.costo(i, modo, hora));
    const cola = new Monticulo();
    segundos[destino] = 0;
    cola.agregar(destino, 0);
    while (!cola.vacio) {
      const [nodo, tiempo] = cola.sacar();
      if (tiempo > segundos[nodo]) continue;
      for (let k = this.inicio[nodo]; k < this.inicio[nodo + 1]; k++) {
        const i = this.incidentes[k];
        const [a, b, , , unaVia] = aristas[i];
        const entraPorElFinal = nodo === b;
        if (unaVia && modo !== "pie" && entraPorElFinal !== (sentido === "ida")) continue;
        const vecino = entraPorElFinal ? a : b;
        const total = tiempo + costos[i];
        if (total < segundos[vecino]) {
          segundos[vecino] = total;
          siguiente[vecino] = i;
          cola.agregar(vecino, total);
        }
      }
    }
    return { segundos, siguiente, destino };
  }

  /** Puntos de una arista, incluidos sus extremos. */
  trazado(arista: number): [number, number][] {
    const [a, b, , , , , forma] = this.datos.aristas[arista];
    const puntos: [number, number][] = [this.datos.nodos[a]];
    for (let i = 0; i < forma.length; i += 2) puntos.push([forma[i], forma[i + 1]]);
    puntos.push(this.datos.nodos[b]);
    return puntos;
  }

  /** Recorrido entre un nodo y el destino, con su largo. */
  ruta(viaje: Viaje, desde: number): { puntos: [number, number][]; metros: number } | null {
    if (!Number.isFinite(viaje.segundos[desde])) return null;
    const puntos: [number, number][] = [this.datos.nodos[desde]];
    let metros = 0;
    for (let nodo = desde; nodo !== viaje.destino;) {
      const i = viaje.siguiente[nodo];
      const [a, b, , , , largo] = this.datos.aristas[i];
      const tramo = this.trazado(i);
      if (nodo === b) tramo.reverse();
      puntos.push(...tramo.slice(1));
      metros += largo;
      nodo = nodo === a ? b : a;
    }
    return { puntos, metros };
  }
}
