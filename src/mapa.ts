import L from "leaflet";
import "leaflet/dist/leaflet.css";

import type { Destino, Evaluado, Servicio, Tipo } from "./deptos";
import { Grafo, type Viaje } from "./grafo";
import { factorTrafico } from "./trafico";

export const COLOR_TIPO: Record<Tipo, string> = {
  colegio: "#e08a00",
  supermercado: "#2f6fd6",
  mall: "#7b3fb5",
  gimnasio: "#b3392b",
  farmacia: "#2b8a3e",
};
const FUERA = "#c9cdc2";
type Banda = { hasta: number; color: string; texto: string };

const TRAFICO: Banda[] = [
  { hasta: 1.2, color: "#8fb9a8", texto: "Fluido" },
  { hasta: 1.6, color: "#e3b341", texto: "Moderado" },
  { hasta: 2.1, color: "#dd6b20", texto: "Lento" },
  { hasta: Infinity, color: "#a61b1b", texto: "Muy lento" },
];

/** Divide el viaje máximo en cuatro bandas; lo que queda fuera va en gris. */
export function bandasTiempo(maximo: number): Banda[] {
  const colores = ["#08404f", "#1b7a8f", "#4fb0b8", "#a3d5cf"];
  const bandas = colores.map((color, i) => {
    const desde = Math.round((maximo * i) / 4);
    const hasta = (maximo * (i + 1)) / 4;
    return { hasta, color, texto: `${desde} a ${Math.round(hasta)} min` };
  });
  return [...bandas, { hasta: Infinity, color: FUERA, texto: `Más de ${maximo} min` }];
}

const COMUNAS: [string, number, number][] = [
  ["Concepción", -36.816, -73.044],
  ["San Pedro de la Paz", -36.855, -73.115],
  ["Hualpén", -36.79, -73.1],
  ["Talcahuano", -36.735, -73.11],
  ["Chiguayante", -36.92, -73.03],
  ["Penco", -36.74, -72.995],
];

export class Mapa {
  readonly leaflet: L.Map;
  private calles = L.layerGroup();
  private servicios = L.layerGroup();
  private ruta = L.layerGroup();
  private marcas = L.layerGroup();
  private trazados: [number, number][][];
  private lienzo = L.canvas({ padding: 0.3 });

  constructor(
    id: string,
    private grafo: Grafo,
  ) {
    this.leaflet = L.map(id, {
      preferCanvas: true,
      zoomControl: false,
      minZoom: 10,
      maxBounds: [
        [-37.15, -73.5],
        [-36.5, -72.6],
      ],
    }).setView([-36.82, -73.055], 12);
    L.control
      .zoom({ position: "topright", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" })
      .addTo(this.leaflet);

    // Si el fondo no está disponible, las calles propias bastan para orientarse.
    const nombres = L.layerGroup(
      COMUNAS.map(([nombre, lat, lon]) =>
        L.marker([lat, lon], {
          icon: L.divIcon({ className: "comuna", html: nombre }),
          interactive: false,
          keyboard: false,
        }),
      ),
    ).addTo(this.leaflet);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap",
    })
      .once("tileload", () => nombres.remove())
      .addTo(this.leaflet);

    this.leaflet.on("zoomend", () =>
      this.servicios.eachLayer((capa) => (capa as L.CircleMarker).setRadius(this.radio())),
    );

    this.trazados = grafo.datos.aristas.map((_, i) => grafo.trazado(i));
    for (const capa of [this.calles, this.servicios, this.ruta, this.marcas]) {
      capa.addTo(this.leaflet);
    }
  }

  /** Colorea cada calle. Con varios destinos usa el más lejano de ellos. */
  pintarCalles(viajes: Viaje[], maximo: number, hora: number, trafico: boolean): Banda[] {
    const bandas = trafico ? TRAFICO : bandasTiempo(maximo);
    const grupos: [number, number][][][] = bandas.map(() => []);
    this.grafo.datos.aristas.forEach(([a, b], i) => {
      let valor = 0;
      if (trafico) valor = factorTrafico(this.grafo.clase(i), hora);
      else {
        for (const { segundos } of viajes) {
          valor = Math.max(valor, (segundos[a] + segundos[b]) / 120);
        }
      }
      grupos[bandas.findIndex((banda) => valor <= banda.hasta)].push(this.trazados[i]);
    });
    this.calles.clearLayers();
    for (let i = bandas.length - 1; i >= 0; i--) {
      const { color } = bandas[i];
      L.polyline(grupos[i], {
        renderer: this.lienzo,
        color,
        weight: color === FUERA ? 1 : 2,
        smoothFactor: 1.5,
        interactive: false,
      }).addTo(this.calles);
    }
    return bandas;
  }

  /** Puntos más chicos al alejarse, para no tapar las calles. */
  private radio(): number {
    return Math.max(2.5, Math.min(7, (this.leaflet.getZoom() - 10) * 1.3));
  }

  pintarServicios(servicios: Servicio[]) {
    this.servicios.clearLayers();
    for (const s of servicios) {
      L.circleMarker([s.lat, s.lon], {
        radius: this.radio(),
        color: "white",
        weight: 1,
        fillColor: COLOR_TIPO[s.tipo],
        fillOpacity: 1,
      })
        .bindTooltip(texto(`${s.nombre || "Sin nombre"} (${s.tipo})`))
        .addTo(this.servicios);
    }
  }

  pintarMarcas(
    destinos: Destino[],
    deptos: Evaluado[],
    cumplen: Set<string>,
    elegido: string | null,
    alElegir: (id: string) => void,
  ) {
    this.marcas.clearLayers();
    for (const d of deptos) {
      const clase = d.id === elegido ? " elegido" : cumplen.has(d.id) ? "" : " fuera";
      const precio = `$${Math.round(d.costo / 1000).toLocaleString("es-CL")} mil`;
      L.marker([d.lat, d.lon], {
        icon: L.divIcon({ className: `precio-mapa${clase}`, html: precio }),
        title: d.nombre,
        alt: `${d.nombre}, ${precio}`,
        zIndexOffset: d.id === elegido ? 2000 : clase ? 0 : 1000,
      })
        .on("click", () => alElegir(d.id))
        .addTo(this.marcas);
    }
    for (const d of destinos) {
      L.marker([d.lat, d.lon], {
        icon: L.divIcon({ className: "destino-mapa", iconSize: [22, 22] }),
        alt: `Destino: ${d.nombre}`,
        zIndexOffset: 1500,
      })
        .bindTooltip(texto(d.nombre))
        .addTo(this.marcas);
    }
  }

  pintarRutas(rutas: [number, number][][], encuadrar: boolean) {
    this.ruta.clearLayers();
    for (const [color, weight] of [
      ["white", 9],
      ["#d6127e", 5],
    ] as const) {
      for (const puntos of rutas) {
        L.polyline(puntos, { color, weight, interactive: false }).addTo(this.ruta);
      }
    }
    const limites = L.latLngBounds(rutas.flat());
    if (encuadrar && limites.isValid())
      this.leaflet.flyToBounds(limites, {
        paddingTopLeft: [50, 50],
        paddingBottomRight: [this.leaflet.getSize().x > 700 ? 240 : 50, 70],
        duration: 0.5,
      });
  }
}

function texto(contenido: string): HTMLElement {
  const nodo = document.createElement("span");
  nodo.textContent = contenido;
  return nodo;
}
