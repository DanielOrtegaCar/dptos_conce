"""Descarga OpenStreetMap y prepara la red vial y los servicios para la web.

Uso: python datos/construir.py public/datos
"""

from __future__ import annotations

import json
import math
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from collections.abc import Iterable
from datetime import date
from pathlib import Path
from typing import Any

Elemento = dict[str, Any]
Punto = tuple[float, float]  # latitud, longitud

OVERPASS = "https://overpass-api.de/api/interpreter"
# Concepción, San Pedro de la Paz, Chiguayante, Hualpén, Talcahuano y Penco
ZONA = "-36.95,-73.18,-36.69,-72.93"

# El orden importa: la web usa la posición como identificador de clase.
CLASES = [
    "autopista",
    "troncal",
    "primaria",
    "secundaria",
    "terciaria",
    "local",
    "puente",
]
CLASE_OSM = {
    "motorway": "autopista",
    "trunk": "troncal",
    "primary": "primaria",
    "secondary": "secundaria",
    "tertiary": "terciaria",
    "unclassified": "local",
    "residential": "local",
    "living_street": "local",
}
# km/h típicos sin congestión, con semáforos y cruces incluidos (estimación)
VELOCIDAD = {
    "autopista": 85,
    "troncal": 50,
    "primaria": 38,
    "secundaria": 33,
    "terciaria": 28,
    "local": 20,
    "puente": 55,
}
LARGO_PUENTE = 300  # metros; los cruces del Biobío concentran la congestión

CATEGORIAS = ["colegio", "supermercado", "mall", "gimnasio", "farmacia"]

CONSULTA_CALLES = f"""[out:json][timeout:120];
way["highway"~"^({"|".join(CLASE_OSM)})(_link)?$"]["access"!~"^(private|no)$"]({ZONA});
out body; >; out skel qt;"""
CONSULTA_SERVICIOS = f"""[out:json][timeout:120];
(
  nwr["amenity"~"^(school|pharmacy)$"]({ZONA});
  nwr["shop"~"^(supermarket|mall|chemist)$"]({ZONA});
  nwr["leisure"="fitness_centre"]({ZONA});
);
out center tags;"""


def descargar(consulta: str, intentos: int = 4) -> list[Elemento]:
    """Consulta Overpass y reintenta si el servidor está ocupado."""
    cuerpo = urllib.parse.urlencode({"data": consulta}).encode()
    peticion = urllib.request.Request(OVERPASS, cuerpo, {"User-Agent": "dptos-conce/1.0"})
    for intento in range(1, intentos + 1):
        try:
            with urllib.request.urlopen(peticion, timeout=180) as respuesta:
                datos = json.load(respuesta)
            if "remark" in datos:  # Overpass avisa así de una respuesta incompleta
                raise OSError(datos["remark"])
            return list(datos["elements"])
        except (OSError, json.JSONDecodeError) as error:
            print(f"Intento {intento}: {error}", file=sys.stderr)
            if intento == intentos:
                raise
            time.sleep(20 * intento)
    raise AssertionError("inalcanzable")


def metros(a: Punto, b: Punto) -> float:
    """Distancia sobre la superficie terrestre."""
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def sentido(etiquetas: dict[str, str]) -> int:
    """Devuelve 0 si es de doble sentido, 1 si sigue el trazado y -1 si va al revés."""
    valor = etiquetas.get("oneway")
    if valor == "-1":
        return -1
    if valor in {"yes", "1", "true"}:
        return 1
    if valor == "no":
        return 0
    es_rotonda = etiquetas.get("junction") in {"roundabout", "circular"}
    es_autopista = etiquetas["highway"] in {"motorway", "motorway_link"}
    return int(es_rotonda or es_autopista)


def mayor_componente(aristas: Iterable[tuple[int, int, int]]) -> set[int]:
    """Nodos desde los que se puede ir y volver a todos los demás (Kosaraju)."""
    salida, entrada = defaultdict(list), defaultdict(list)
    for a, b, una_via in aristas:
        salida[a].append(b)
        entrada[b].append(a)
        if not una_via:
            salida[b].append(a)
            entrada[a].append(b)

    orden: list[int] = []
    vistos: set[int] = set()
    for raiz in list(salida):
        if raiz in vistos:
            continue
        vistos.add(raiz)
        pila = [(raiz, iter(salida[raiz]))]
        while pila:
            nodo, vecinos = pila[-1]
            siguiente = next((v for v in vecinos if v not in vistos), None)
            if siguiente is None:
                orden.append(nodo)
                pila.pop()
            else:
                vistos.add(siguiente)
                pila.append((siguiente, iter(salida.get(siguiente, ()))))

    mayor: set[int] = set()
    asignados: set[int] = set()
    for raiz in reversed(orden):
        if raiz in asignados:
            continue
        asignados.add(raiz)
        grupo, por_ver = {raiz}, [raiz]
        while por_ver:
            for vecino in entrada.get(por_ver.pop(), ()):
                if vecino not in asignados:
                    asignados.add(vecino)
                    grupo.add(vecino)
                    por_ver.append(vecino)
        mayor = max(mayor, grupo, key=len)
    return mayor


def construir_red(elementos: list[Elemento]) -> dict[str, Any]:
    """Convierte las calles en un grafo cuyos nodos son cruces y extremos."""
    coords = {e["id"]: (e["lat"], e["lon"]) for e in elementos if e["type"] == "node"}
    vias = [e for e in elementos if e["type"] == "way"]
    usos = Counter(n for via in vias for n in via["nodes"])
    for via in vias:
        usos.update((via["nodes"][0], via["nodes"][-1]))

    tramos: list[tuple[int, int, int, int, list[int]]] = []
    for via in vias:
        etiquetas = via["tags"]
        direccion = sentido(etiquetas)
        nodos = via["nodes"][::-1] if direccion < 0 else via["nodes"]
        nodos = [n for n in nodos if n in coords]
        clase = CLASE_OSM[etiquetas["highway"].removesuffix("_link")]
        largo_via = sum(metros(coords[a], coords[b]) for a, b in zip(nodos, nodos[1:]))
        es_puente = etiquetas.get("bridge", "no") != "no" and largo_via > LARGO_PUENTE
        if es_puente and clase not in {"terciaria", "local"}:
            clase = "puente"
        velocidad = VELOCIDAD[clase]
        if etiquetas.get("maxspeed", "").isdigit():
            velocidad = min(velocidad, int(etiquetas["maxspeed"]))

        inicio = 0
        for i in range(1, len(nodos)):
            if usos[nodos[i]] > 1 or i == len(nodos) - 1:
                parte = nodos[inicio : i + 1]
                largo = sum(metros(coords[a], coords[b]) for a, b in zip(parte, parte[1:]))
                if parte[0] != parte[-1]:
                    numero = CLASES.index(clase)
                    tramos.append(
                        (numero, velocidad, abs(direccion), max(1, round(largo)), parte)
                    )
                inicio = i

    validos = mayor_componente((t[4][0], t[4][-1], t[2]) for t in tramos)
    indice: dict[int, int] = {}
    nodos_salida: list[list[float]] = []
    aristas: list[list[Any]] = []
    for clase_, velocidad, una_via, largo_, parte in tramos:
        if parte[0] not in validos or parte[-1] not in validos:
            continue
        for extremo in (parte[0], parte[-1]):
            if extremo not in indice:
                indice[extremo] = len(nodos_salida)
                nodos_salida.append([round(c, 5) for c in coords[extremo]])
        forma = [round(c, 5) for n in parte[1:-1] for c in coords[n]]
        a, b = indice[parte[0]], indice[parte[-1]]
        aristas.append([a, b, clase_, velocidad, una_via, largo_, forma])
    return {
        "fecha": date.today().isoformat(),
        "clases": CLASES,
        "nodos": nodos_salida,
        "aristas": aristas,
    }


def categoria(etiquetas: dict[str, str]) -> str | None:
    """Clasifica un lugar de OpenStreetMap."""
    if etiquetas.get("amenity") == "school":
        return "colegio"
    if etiquetas.get("amenity") == "pharmacy" or etiquetas.get("shop") == "chemist":
        return "farmacia"
    if etiquetas.get("leisure") == "fitness_centre":
        return "gimnasio"
    return {"supermarket": "supermercado", "mall": "mall"}.get(etiquetas.get("shop", ""))


def construir_servicios(elementos: list[Elemento]) -> list[dict[str, Any]]:
    """Deja nombre, categoría y ubicación, sin los duplicados de OpenStreetMap."""
    servicios: list[dict[str, Any]] = []
    for e in elementos:
        etiquetas = e.get("tags", {})
        tipo = categoria(etiquetas)
        centro = e.get("center", e)
        if tipo is None or "lat" not in centro:
            continue
        nombre = etiquetas.get("name") or etiquetas.get("brand") or ""
        punto = (centro["lat"], centro["lon"])
        # Un mismo lugar suele estar como punto y como edificio
        if any(
            s["tipo"] == tipo
            and s["nombre"] == nombre
            and metros((s["lat"], s["lon"]), punto) < 80
            for s in servicios
        ):
            continue
        servicios.append(
            {
                "tipo": tipo,
                "nombre": nombre,
                "lat": round(punto[0], 5),
                "lon": round(punto[1], 5),
            }
        )
    return sorted(servicios, key=lambda s: (s["tipo"], s["nombre"], s["lat"]))


def main() -> None:
    """Genera ``red.json`` y ``servicios.json``."""
    carpeta = Path(sys.argv[1])
    carpeta.mkdir(parents=True, exist_ok=True)
    red = construir_red(descargar(CONSULTA_CALLES))
    time.sleep(5)
    servicios = construir_servicios(descargar(CONSULTA_SERVICIOS))
    conteo = Counter(s["tipo"] for s in servicios)
    print(f"{len(red['nodos'])} cruces, {len(red['aristas'])} tramos, {dict(conteo)}")
    if len(red["nodos"]) < 5000 or set(conteo) != set(CATEGORIAS):
        sys.exit("Los datos parecen incompletos; no se guardan.")
    for nombre, datos in (("red", red), ("servicios", servicios)):
        texto = json.dumps(datos, ensure_ascii=False, separators=(",", ":"))
        (carpeta / f"{nombre}.json").write_text(texto + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
