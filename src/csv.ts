import type { Depto } from "./deptos";

/** Filas de un CSV separado por coma o punto y coma, con comillas opcionales. */
export function leerFilas(texto: string): string[][] {
  const limpio = texto.replace(/^\uFEFF/, "");
  const cabecera = limpio.split("\n", 1)[0];
  const separador = cabecera.split(";").length > cabecera.split(",").length ? ";" : ",";
  const filas: string[][] = [[]];
  let celda = "";
  let entreComillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (entreComillas) {
      if (c !== '"') celda += c;
      else if (limpio[i + 1] === '"') {
        celda += '"';
        i++;
      } else entreComillas = false;
    } else if (c === '"') entreComillas = true;
    else if (c === separador || c === "\n") {
      filas.at(-1)!.push(celda.trim());
      celda = "";
      if (c === "\n") filas.push([]);
    } else celda += c;
  }
  filas.at(-1)!.push(celda.trim());
  return filas.filter((fila) => fila.some(Boolean));
}

/** Entiende "$450.000", "450000" y "1.250.000". */
export function leerPesos(texto: string | undefined): number {
  return Number((texto ?? "").replace(/\D/g, "")) || 0;
}

function decimal(texto: string | undefined): number {
  return Number.parseFloat((texto ?? "").replace(",", ".")) || 0;
}

// Incluye los nombres de columna del notebook original.
const COLUMNAS: Record<string, string[]> = {
  nombre: ["nombre", "direccion", "dirección"],
  url: ["url", "enlace", "link"],
  arriendo: ["arriendo", "precio_arriendo", "precio"],
  gastos: ["gastos", "gastos_comunes", "gasto_comun"],
  dormitorios: ["dormitorios", "piezas"],
  banos: ["banos", "baños"],
  m2: ["m2", "metros"],
  lat: ["lat", "latitud"],
  lon: ["lon", "longitud"],
};

/** Departamentos de un CSV. Los que no traen coordenadas quedan con lat y lon en 0. */
export function leerDeptos(texto: string): Depto[] {
  const [cabecera = [], ...filas] = leerFilas(texto);
  const nombres = cabecera.map((c) => c.toLowerCase());
  const posicion = Object.fromEntries(
    Object.entries(COLUMNAS).map(([campo, alias]) => [
      campo,
      nombres.findIndex((n) => alias.includes(n)),
    ]),
  );
  if (posicion.nombre < 0 || posicion.arriendo < 0) {
    throw new Error(
      "El CSV necesita al menos las columnas nombre (o direccion) y arriendo.",
    );
  }
  return filas
    .map((fila) => {
      const valor = (campo: string): string | undefined => fila[posicion[campo]];
      return {
        id: crypto.randomUUID(),
        nombre: valor("nombre") ?? "",
        url: valor("url") ?? "",
        arriendo: leerPesos(valor("arriendo")),
        gastos: leerPesos(valor("gastos")),
        dormitorios: decimal(valor("dormitorios")),
        banos: decimal(valor("banos")),
        m2: decimal(valor("m2")),
        lat: decimal(valor("lat")),
        lon: decimal(valor("lon")),
      };
    })
    .filter((d) => d.nombre && d.arriendo > 0);
}

export function escribirDeptos(deptos: Depto[]): string {
  const campos = Object.keys(COLUMNAS) as (keyof Depto)[];
  const celda = (valor: Depto[keyof Depto]) =>
    `"${String(valor ?? "").replaceAll('"', '""')}"`;
  return [
    campos.join(","),
    ...deptos.map((d) => campos.map((c) => celda(d[c])).join(",")),
  ].join("\n");
}
