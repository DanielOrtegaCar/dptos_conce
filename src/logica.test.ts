import { describe, expect, it } from "vitest";

import { escribirDeptos, leerDeptos, leerPesos } from "./csv";
import { cumple, evaluar, ordenar, type Depto, type Filtros } from "./deptos";
import { leerLugar } from "./geocodificar";
import { Grafo, type RedDatos } from "./grafo";
import { CONGESTION, factorTrafico } from "./trafico";

// 0 —local→ 1 —local→ 2   (una vía hacia la derecha)
// 0 ———— puente ———— 2    (doble sentido, más rápido sin tráfico)
// 2 ———— autopista ———— 3
const RED: RedDatos = {
  fecha: "2026-01-01",
  clases: ["local", "puente", "autopista"],
  nodos: [
    [-36.8, -73.0],
    [-36.8, -72.99],
    [-36.8, -72.98],
    [-36.8, -72.9],
  ],
  aristas: [
    [0, 1, 0, 36, 1, 1000, []],
    [1, 2, 0, 36, 1, 1000, [-36.801, -72.985]],
    [0, 2, 1, 60, 0, 2000, []],
    [2, 3, 2, 90, 0, 9000, []],
  ],
};
const grafo = new Grafo(RED);

describe("ruteo", () => {
  it("elige la ruta más rápida según la hora", () => {
    const noche = grafo.calcular(2, "auto", 3, "ida");
    expect(noche.segundos[0]).toBeCloseTo(120);
    expect(grafo.ruta(noche, 0)?.metros).toBe(2000);

    const punta = grafo.calcular(2, "auto", 8, "ida");
    expect(punta.segundos[0]).toBeCloseTo(200 * factorTrafico("local", 8));
    expect(grafo.ruta(punta, 0)?.puntos).toEqual([
      [-36.8, -73.0],
      [-36.8, -72.99],
      [-36.801, -72.985],
      [-36.8, -72.98],
    ]);
  });

  it("respeta el sentido de las calles a la ida y a la vuelta", () => {
    expect(grafo.calcular(0, "auto", 3, "ida").segundos[1]).toBeCloseTo(100 + 120);
    expect(grafo.calcular(0, "auto", 3, "vuelta").segundos[1]).toBeCloseTo(100);
  });

  it("a pie ignora el sentido, pero no entra a la autopista", () => {
    const viaje = grafo.calcular(0, "pie", 8, "ida");
    expect(viaje.segundos[1]).toBeCloseTo(750);
    expect(viaje.segundos[3]).toBe(Infinity);
    expect(grafo.ruta(viaje, 3)).toBeNull();
  });

  it("no asigna una dirección a un nodo que solo tiene autopista", () => {
    expect(grafo.masCercano({ lat: -36.8, lon: -72.9 }).nodo).toBe(2);
  });

  it("coincide con fuerza bruta en una red aleatoria", () => {
    let semilla = 7;
    const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    const n = 30;
    const red: RedDatos = {
      fecha: "",
      clases: ["local"],
      nodos: Array.from({ length: n }, () => [-36.8 + azar() / 10, -73 + azar() / 10]),
      aristas: Array.from({ length: 90 }, () => [
        Math.floor(azar() * n),
        Math.floor(azar() * n),
        0,
        30,
        azar() < 0.5 ? 1 : 0,
        Math.ceil(azar() * 900),
        [],
      ]),
    };
    const g = new Grafo(red);
    // Bellman-Ford hacia el nodo 0
    const d = new Array<number>(n).fill(Infinity);
    d[0] = 0;
    for (let k = 0; k < n; k++) {
      red.aristas.forEach(([a, b, , , unaVia], i) => {
        const c = g.costo(i, "auto", 8);
        d[a] = Math.min(d[a], d[b] + c);
        if (!unaVia) d[b] = Math.min(d[b], d[a] + c);
      });
    }
    const { segundos } = g.calcular(0, "auto", 8, "ida");
    d.forEach((valor, i) =>
      Number.isFinite(valor)
        ? expect(segundos[i]).toBeCloseTo(valor, 6)
        : expect(segundos[i]).toBe(Infinity),
    );
  });
});

describe("tráfico", () => {
  it("cubre las 24 horas y nunca acelera el viaje", () => {
    expect(CONGESTION).toHaveLength(24);
    for (let h = 0; h < 24; h++)
      expect(factorTrafico("puente", h)).toBeGreaterThanOrEqual(1);
    expect(factorTrafico("puente", 8)).toBeGreaterThan(factorTrafico("local", 8));
  });
});

const depto = (cambios: Partial<Depto>): Depto => ({
  id: "x",
  nombre: "Depto",
  url: "",
  arriendo: 400_000,
  gastos: 50_000,
  dormitorios: 2,
  banos: 1,
  m2: 50,
  lat: -36.8,
  lon: -73.0,
  ...cambios,
});
const FILTROS: Filtros = {
  maxCosto: 500_000,
  minDormitorios: 1,
  maxMinutos: 10,
  tipos: ["farmacia"],
  exigirCerca: true,
  maxPie: 15,
};

describe("departamentos", () => {
  const destinos = [{ id: "d", nombre: "Trabajo", viajes: 5, lat: -36.8, lon: -72.98 }];
  const viajes = [grafo.calcular(2, "auto", 3, "ida")];
  const farmacia = { tipo: "farmacia" as const, nombre: "F", lat: -36.8, lon: -73.001 };
  const [evaluado] = evaluar([depto({})], grafo, destinos, viajes, [farmacia]);

  it("suma gastos comunes y tiempo semanal", () => {
    expect(evaluado.costo).toBe(450_000);
    expect(evaluado.peor).toBeCloseTo(2);
    expect(evaluado.horasSemana).toBeCloseTo(10 / 60);
    expect(evaluado.cerca.farmacia?.minutos).toBeCloseTo(1.45, 1);
  });

  it("aplica cada filtro", () => {
    expect(cumple(evaluado, FILTROS)).toBe(true);
    expect(cumple(evaluado, { ...FILTROS, maxCosto: 440_000 })).toBe(false);
    expect(cumple(evaluado, { ...FILTROS, minDormitorios: 3 })).toBe(false);
    expect(cumple(evaluado, { ...FILTROS, maxMinutos: 1 })).toBe(false);
    expect(cumple(evaluado, { ...FILTROS, tipos: ["mall"] })).toBe(false);
    expect(cumple(evaluado, { ...FILTROS, tipos: ["mall"], exigirCerca: false })).toBe(
      true,
    );
  });

  it("ordena por costo, tiempo o equilibrio", () => {
    const a = { ...evaluado, id: "barato", costo: 100, horasSemana: 10 };
    const b = { ...evaluado, id: "cerca", costo: 200, horasSemana: 1 };
    const c = { ...evaluado, id: "medio", costo: 120, horasSemana: 2 };
    const ids = (orden: Parameters<typeof ordenar>[1]) =>
      ordenar([a, b, c], orden).map((d) => d.id);
    expect(ids("costo")[0]).toBe("barato");
    expect(ids("tiempo")[0]).toBe("cerca");
    expect(ids("equilibrio")[0]).toBe("medio");
  });
});

describe("direcciones", () => {
  it("distingue una dirección exacta de una calle", () => {
    const lugar = { lat: "-36.8", lon: "-73.0" };
    expect(leerLugar({ ...lugar, category: "building" })?.aproximado).toBe(false);
    expect(leerLugar({ ...lugar, category: "highway" })?.aproximado).toBe(true);
    expect(leerLugar(undefined)).toBeNull();
  });
});

describe("CSV", () => {
  it("lee las columnas del notebook original", () => {
    const [d] = leerDeptos(
      "direccion;precio_arriendo;piezas;banos;m2;latitud;longitud;url\n" +
        '"Freire 760; Concepción";$450.000;2;1;48,5;-36.82;-73.05;https://a.cl/1\n',
    );
    expect(d).toMatchObject({
      nombre: "Freire 760; Concepción",
      arriendo: 450_000,
      dormitorios: 2,
      m2: 48.5,
      lat: -36.82,
    });
  });

  it("recupera lo que exporta", () => {
    const original = depto({ nombre: 'Torre "Sur", 5' });
    const [leido] = leerDeptos(escribirDeptos([original]));
    expect({ ...leido, id: "x" }).toEqual(original);
  });

  it("descarta filas sin precio y explica si faltan columnas", () => {
    expect(leerDeptos("nombre,arriendo\nA,\nB,300000")).toHaveLength(1);
    expect(() => leerDeptos("a,b\n1,2")).toThrow("columnas");
    expect(leerPesos("$1.250.000")).toBe(1_250_000);
  });
});
