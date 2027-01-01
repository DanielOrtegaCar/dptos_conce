import { escribirDeptos, leerDeptos, leerPesos } from "./csv";
import {
  cumple,
  evaluar,
  ordenar,
  TIPOS,
  type Depto,
  type Destino,
  type Evaluado,
  type Filtros,
  type Orden,
  type Servicio,
  type Tipo,
} from "./deptos";
import { DEPTOS, DESTINOS } from "./ejemplos";
import "./estilo.css";
import { buscarDireccion } from "./geocodificar";
import {
  Grafo,
  type Modo,
  type Punto,
  type RedDatos,
  type Sentido,
  type Viaje,
} from "./grafo";
import { COLOR_TIPO, Mapa, type Color, type Fondo } from "./mapa";
import { CONGESTION } from "./trafico";

const CLAVE = "dptos-conce";
const PLURAL: Record<Tipo, string> = {
  colegio: "Colegios",
  supermercado: "Supermercados",
  mall: "Malls",
  gimnasio: "Gimnasios",
  farmacia: "Farmacias",
};

type Estado = Filtros & {
  destinos: Destino[];
  deptos: Depto[];
  modo: Modo;
  sentido: Sentido;
  hora: number;
  orden: Orden;
  color: Color;
  fondo: Fondo;
};
const INICIAL: Estado = {
  destinos: DESTINOS,
  deptos: DEPTOS,
  modo: "auto",
  sentido: "ida",
  hora: 8,
  orden: "equilibrio",
  color: "tiempo",
  fondo: "calles",
  maxCosto: 650_000,
  minDormitorios: 0,
  maxMinutos: 30,
  tipos: ["supermercado", "farmacia"],
  exigirCerca: false,
  maxPie: 15,
};

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function crear<K extends keyof HTMLElementTagNameMap>(
  etiqueta: K,
  propiedades: Partial<HTMLElementTagNameMap[K]> = {},
  ...hijos: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const nodo = Object.assign(document.createElement(etiqueta), propiedades);
  nodo.append(...hijos);
  return nodo;
}

const pesos = (valor: number) => `$${valor.toLocaleString("es-CL")}`;
const minutos = (valor: number) =>
  Number.isFinite(valor) ? `${Math.max(1, Math.round(valor))} min` : "sin ruta";

let temporizador = 0;
function avisar(mensaje: string, fijo = false) {
  $("mensaje").textContent = mensaje;
  $("mensaje").hidden = !mensaje;
  clearTimeout(temporizador);
  if (!fijo) temporizador = window.setTimeout(() => ($("mensaje").hidden = true), 6000);
}

function cargarEstado(): Estado {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE) ?? "{}") as Partial<Estado>;
    return { ...INICIAL, ...guardado };
  } catch {
    return { ...INICIAL };
  }
}

async function bajar<T>(nombre: string): Promise<T> {
  const respuesta = await fetch(`./datos/${nombre}.json`);
  if (!respuesta.ok) throw new Error(`No se pudo cargar ${nombre} (${respuesta.status})`);
  return (await respuesta.json()) as T;
}

function iniciar(red: RedDatos, servicios: Servicio[]) {
  const estado = cargarEstado();
  const grafo = new Grafo(red);
  const mapa = new Mapa("mapa", grafo);
  let elegido: string | null = null;
  let viajes: Viaje[] = [];
  let evaluados: Evaluado[] = [];
  let alMarcar: ((punto: Punto) => void) | null = null;
  $("fecha").textContent = `datos del ${red.fecha.split("-").reverse().join("-")}`;

  function guardar() {
    try {
      localStorage.setItem(CLAVE, JSON.stringify(estado));
    } catch {
      // Sin almacenamiento la página funciona igual, pero no recuerda los cambios.
    }
  }

  /** Recalcula viajes y evaluación; después actualiza toda la pantalla. */
  function calcular() {
    viajes = estado.destinos.map((d) =>
      grafo.calcular(grafo.masCercano(d).nodo, estado.modo, estado.hora, estado.sentido),
    );
    evaluados = evaluar(estado.deptos, grafo, estado.destinos, viajes, servicios);
    mostrar();
  }

  function mostrar() {
    guardar();
    const visibles = ordenar(
      evaluados.filter((d) => cumple(d, estado)),
      estado.orden,
    );
    mapa.cambiarFondo(estado.fondo);
    const bandas = mapa.pintarCalles(viajes, estado.maxMinutos, estado.hora, estado.color);
    $("escala").replaceChildren(
      ...bandas.map(({ color, texto }) => {
        const muestra = crear("i");
        muestra.style.background = color;
        return crear("div", {}, muestra, texto);
      }),
    );
    $("rango").textContent = {
      tiempo: `0 a más de ${estado.maxMinutos} min`,
      trafico: "Fluido a muy lento",
      nada: "",
    }[estado.color];
    mapa.pintarServicios(servicios.filter((s) => estado.tipos.includes(s.tipo)));
    mapa.pintarMarcas(
      estado.destinos,
      evaluados,
      new Set(visibles.map((d) => d.id)),
      elegido,
      elegir,
    );
    $("resumen").textContent = estado.destinos.length
      ? `${visibles.length} de ${evaluados.length} departamentos cumplen lo que buscas.`
      : "Agrega un destino para calcular los viajes.";
    $("aviso-ejemplos").hidden = !estado.deptos.some((d) => d.ejemplo);
    $("lista").replaceChildren(...visibles.map(fichaDepto));
    mostrarControles();
  }

  function mostrarControles() {
    $("ver-hora").textContent = `${estado.hora}:00`;
    $("ver-max-minutos").textContent = `${estado.maxMinutos} min`;
    $("ver-max-costo").textContent = pesos(estado.maxCosto);
    $("ver-max-pie").textContent = `${estado.maxPie} min a pie`;
    $("barras-hora").replaceChildren(
      ...CONGESTION.map((nivel, hora) => {
        const barra = crear("i", { className: hora === estado.hora ? "activa" : "" });
        barra.style.height = `${8 + nivel * 92}%`;
        return barra;
      }),
    );
    $("destinos").replaceChildren(
      ...estado.destinos.map((d) => {
        const viajesSemana = crear("input", {
          type: "number",
          min: "0",
          max: "21",
          value: String(d.viajes),
        });
        viajesSemana.onchange = () => {
          d.viajes = Math.max(0, Number(viajesSemana.value) || 0);
          calcular();
        };
        const quitar = crear("button", { type: "button", className: "quitar" }, "×");
        quitar.ariaLabel = `Quitar ${d.nombre}`;
        quitar.onclick = () => {
          estado.destinos = estado.destinos.filter((otro) => otro !== d);
          elegir(null);
          calcular();
        };
        return crear(
          "li",
          {},
          crear("span", {}, d.nombre),
          crear("label", {}, viajesSemana, "por semana"),
          quitar,
        );
      }),
    );
  }

  function fichaDepto(d: Evaluado): HTMLLIElement {
    const abierto = d.id === elegido;
    const abrir = crear(
      "button",
      { type: "button", className: "abrir" },
      crear("strong", {}, d.nombre),
      crear("span", { className: "precio" }, pesos(d.costo)),
      crear("small", {}, `${d.dormitorios} dorm., ${d.banos} baños, ${d.m2 || "?"} m²`),
      crear("small", {}, estado.destinos.length ? `hasta ${minutos(d.peor)}` : ""),
    );
    abrir.ariaExpanded = String(abierto);
    abrir.onclick = () => elegir(abierto ? null : d.id);
    const ficha = crear("li", { className: abierto ? "elegido" : "" }, abrir);
    if (!abierto) return ficha;

    const datos = crear("dl");
    const dato = (nombre: string, valor: string) =>
      datos.append(crear("dt", {}, nombre), crear("dd", {}, valor));
    dato("Arriendo", pesos(d.arriendo));
    dato("Gastos comunes", d.gastos ? pesos(d.gastos) : "sin dato");
    estado.destinos.forEach((destino, i) => {
      const ruta = grafo.ruta(viajes[i], d.nodo);
      const km = ruta ? `, ${(ruta.metros / 1000).toFixed(1).replace(".", ",")} km` : "";
      dato(destino.nombre, minutos(d.minutos[i]) + km);
    });
    if (estado.destinos.length && Number.isFinite(d.horasSemana)) {
      dato(
        `Por semana, solo ${estado.sentido}`,
        `${d.horasSemana.toFixed(1).replace(".", ",")} h`,
      );
    }
    for (const tipo of TIPOS) {
      const cercano = d.cerca[tipo];
      if (cercano) {
        const nombre = cercano.servicio.nombre || `${tipo} sin nombre`;
        dato(`${PLURAL[tipo]}: ${nombre}`, `${minutos(cercano.minutos)} a pie`);
      }
    }
    ficha.append(datos);
    if (/^https?:\/\//.test(d.url)) {
      ficha.append(
        crear("a", { href: d.url, target: "_blank", rel: "noopener" }, "Ver el aviso"),
        " ",
      );
    }
    const quitar = crear(
      "button",
      { type: "button", className: "enlace" },
      "Quitar de la lista",
    );
    quitar.onclick = () => {
      estado.deptos = estado.deptos.filter((otro) => otro.id !== d.id);
      elegir(null);
      calcular();
    };
    ficha.append(quitar);
    return ficha;
  }

  function elegir(id: string | null, encuadrar = true) {
    elegido = id;
    const depto = evaluados.find((d) => d.id === id);
    mapa.pintarRutas(
      depto ? viajes.map((viaje) => grafo.ruta(viaje, depto.nodo)?.puntos ?? []) : [],
      encuadrar,
    );
    mostrar();
    document.querySelector("#lista .elegido")?.scrollIntoView({ block: "nearest" });
  }

  // ------------------------------------------------------------------ controles

  function enlazar(id: string, leer: () => unknown, escribir: (valor: string) => void) {
    const control = $<HTMLInputElement | HTMLSelectElement>(id);
    control.value = String(leer());
    control.oninput = () => {
      escribir(control.value);
      // El mapa se redibuja una vez por cuadro aunque se arrastre el control.
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(() => {
        calcular();
        if (elegido) elegir(elegido, false);
      });
    };
  }
  let cuadro = 0;
  enlazar(
    "modo",
    () => estado.modo,
    (v) => (estado.modo = v as Modo),
  );
  enlazar(
    "sentido",
    () => estado.sentido,
    (v) => (estado.sentido = v as Sentido),
  );
  enlazar(
    "orden",
    () => estado.orden,
    (v) => (estado.orden = v as Orden),
  );
  enlazar(
    "hora",
    () => estado.hora,
    (v) => (estado.hora = Number(v)),
  );
  enlazar(
    "max-minutos",
    () => estado.maxMinutos,
    (v) => (estado.maxMinutos = Number(v)),
  );
  enlazar(
    "max-costo",
    () => estado.maxCosto,
    (v) => (estado.maxCosto = Number(v)),
  );
  enlazar(
    "max-pie",
    () => estado.maxPie,
    (v) => (estado.maxPie = Number(v)),
  );
  enlazar(
    "min-dormitorios",
    () => estado.minDormitorios,
    (v) => (estado.minDormitorios = Number(v)),
  );
  enlazar(
    "colorear",
    () => estado.color,
    (v) => (estado.color = v as Color),
  );
  enlazar(
    "fondo",
    () => estado.fondo,
    (v) => (estado.fondo = v as Fondo),
  );

  const exigir = $<HTMLInputElement>("exigir-cerca");
  exigir.checked = estado.exigirCerca;
  exigir.onchange = () => {
    estado.exigirCerca = exigir.checked;
    mostrar();
  };
  $("tipos").append(
    ...TIPOS.map((tipo) => {
      const casilla = crear("input", {
        type: "checkbox",
        id: `tipo-${tipo}`,
        checked: estado.tipos.includes(tipo),
      });
      casilla.onchange = () => {
        estado.tipos = TIPOS.filter((t) =>
          t === tipo ? casilla.checked : estado.tipos.includes(t),
        );
        mostrar();
      };
      const muestra = crear("span", { className: "muestra" });
      muestra.style.background = COLOR_TIPO[tipo];
      return crear("label", { className: "casilla" }, casilla, muestra, PLURAL[tipo]);
    }),
  );

  // ---------------------------------------------------------- agregar lugares

  function marcar(mensaje: string, accion: (punto: Punto) => void) {
    avisar(mensaje, true);
    $("mapa").classList.add("marcando");
    $("zona-mapa").scrollIntoView({ block: "nearest" });
    alMarcar = accion;
  }
  mapa.leaflet.on("click", ({ latlng }) => {
    if (!alMarcar) return;
    const accion = alMarcar;
    alMarcar = null;
    avisar("");
    $("mapa").classList.remove("marcando");
    accion({ lat: latlng.lat, lon: latlng.lng });
  });

  function agregarDestino(nombre: string, punto: Punto) {
    estado.destinos = [
      ...estado.destinos,
      { id: crypto.randomUUID(), nombre, viajes: 5, lat: punto.lat, lon: punto.lon },
    ];
    $<HTMLFormElement>("form-destino").reset();
    elegir(null);
    calcular();
  }
  const nombreDestino = () =>
    $<HTMLInputElement>("buscar-destino").value.trim() || "Punto en el mapa";
  $("marcar-destino").onclick = () =>
    marcar("Toca el mapa donde está tu destino.", (p) =>
      agregarDestino(nombreDestino(), p),
    );
  $("form-destino").onsubmit = (evento) => {
    evento.preventDefault();
    const nombre = nombreDestino();
    void ubicar(nombre, (punto) => agregarDestino(nombre, punto));
  };

  async function ubicar(direccion: string, accion: (punto: Punto) => void) {
    avisar("Buscando la dirección…", true);
    try {
      const punto = await buscarDireccion(direccion);
      if (punto) {
        avisar("");
        accion(punto);
        if (punto.aproximado) {
          avisar("Encontré la calle, pero no el número: la ubicación es aproximada.");
        }
        return;
      }
      marcar("No encontré esa dirección. Toca el mapa para ubicarla.", accion);
    } catch {
      marcar(
        "El buscador de direcciones no está disponible. Toca el mapa para ubicarla.",
        accion,
      );
    }
  }

  const formulario = $<HTMLFormElement>("form-depto");
  const campo = (id: string) => $<HTMLInputElement>(id).value.trim();
  function agregarDepto(punto: Punto) {
    const depto: Depto = {
      id: crypto.randomUUID(),
      nombre: campo("d-nombre"),
      url: campo("d-url"),
      arriendo: leerPesos(campo("d-arriendo")),
      gastos: leerPesos(campo("d-gastos")),
      dormitorios: Number(campo("d-dormitorios")),
      banos: Number(campo("d-banos")),
      m2: Number(campo("d-m2")),
      lat: punto.lat,
      lon: punto.lon,
    };
    estado.deptos = [...estado.deptos, depto];
    formulario.reset();
    calcular();
    elegir(depto.id);
    const visible = evaluados.some((d) => d.id === depto.id && cumple(d, estado));
    avisar(
      visible ? "Departamento agregado." : "Agregado, pero no cumple tus filtros actuales.",
    );
  }
  formulario.onsubmit = (evento) => {
    evento.preventDefault();
    void ubicar(campo("d-nombre"), agregarDepto);
  };
  $("marcar-depto").onclick = () => {
    if (formulario.reportValidity()) {
      marcar("Toca el mapa donde está el departamento.", agregarDepto);
    }
  };
  $("quitar-ejemplos").onclick = () => {
    estado.deptos = estado.deptos.filter((d) => !d.ejemplo);
    elegir(null);
    calcular();
  };

  async function importar(archivo: File) {
    const nuevos = leerDeptos(await archivo.text());
    const listos: Depto[] = [];
    let aproximados = 0;
    for (const [i, depto] of nuevos.entries()) {
      if (!depto.lat || !depto.lon) {
        avisar(`Ubicando direcciones: ${i + 1} de ${nuevos.length}`, true);
        const punto = await buscarDireccion(depto.nombre).catch(() => null);
        if (!punto) continue;
        depto.lat = punto.lat;
        depto.lon = punto.lon;
        if (punto.aproximado) {
          depto.nombre += " (ubicación aproximada)";
          aproximados++;
        }
      }
      listos.push(depto);
    }
    estado.deptos = [...estado.deptos, ...listos];
    calcular();
    const faltan = nuevos.length - listos.length;
    avisar(
      `${listos.length} departamentos importados.` +
        (aproximados ? ` ${aproximados} con ubicación aproximada.` : "") +
        (faltan ? ` ${faltan} no se pudieron ubicar: agrega sus columnas lat y lon.` : ""),
    );
  }
  const csv = $<HTMLInputElement>("csv");
  csv.onchange = () => {
    const archivo = csv.files?.[0];
    csv.value = "";
    if (archivo) importar(archivo).catch((error: Error) => avisar(error.message));
  };
  $("copiar").onclick = () => {
    navigator.clipboard
      .writeText(escribirDeptos(estado.deptos))
      .then(() => avisar("Lista copiada. Pégala en un archivo .csv para guardarla."))
      .catch(() => avisar("El navegador no permitió copiar."));
  };

  calcular();
}

Promise.all([bajar<RedDatos>("red"), bajar<Servicio[]>("servicios")])
  .then(([red, servicios]) => iniciar(red, servicios))
  .catch((error: Error) => {
    $("resumen").textContent = `${error.message}. Recarga la página para reintentar.`;
  });
