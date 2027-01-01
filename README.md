# Dónde vivir en Conce

Mapa web para buscar arriendo en el Gran Concepción. Responde tres preguntas a la vez:
cuánto pagas, cuánto viajas y qué tienes cerca.

**[Abrir el mapa](https://danielortegacar.github.io/dptos_conce/)**

![Mapa con departamentos, tiempos de viaje y filtros](docs/mapa.jpg)

## Qué hace

- **Viajes a varios destinos.** Calcula la ruta más rápida al trabajo, la universidad o
  cualquier punto, en auto, en bicicleta o a pie, de ida o de vuelta.
- **Zona alcanzable.** Colorea las calles desde las que llegas a *todos* tus destinos
  dentro del tiempo que elijas.
- **Tráfico por hora.** Cambia la hora de salida y el mapa se recalcula.
- **Fondo a elección.** Mapa de calles o satélite de Esri, o un mapa claro.
- **Puntos de interés.** Muestra colegios, supermercados, malls, gimnasios y farmacias, y
  puede exigir que estén a cierta distancia a pie.
- **Tu lista.** Agrega departamentos a mano o desde un CSV, y ordénalos por costo, viaje o
  equilibrio entre ambos. Se guarda solo en tu navegador.

## Uso

Requiere Node.js 22 o superior.

```bash
npm ci
npm run dev
```

La página parte con departamentos inventados, con precios de mercado de enero de 2027. Para importar los
tuyos, usa un CSV con al menos `direccion` y `arriendo`. También acepta `gastos`,
`dormitorios`, `banos`, `m2`, `lat`, `lon` y `url`. Si faltan las coordenadas, busca la
dirección.

## Cómo funciona

```mermaid
flowchart LR
  O[OpenStreetMap] --> P[construir.py<br/>calles y servicios]
  P --> J[JSON estático]
  J --> G[Dijkstra<br/>en el navegador]
  T[Tráfico por hora<br/>y tipo de calle] --> G
  G --> M[Mapa y lista]
  C[Tus departamentos] --> M
```

No hay servidor. La red tiene cerca de 24.000 cruces, y Dijkstra parte desde cada destino
hacia toda la ciudad: con un solo cálculo se conoce el tiempo desde cualquier calle.

| Archivo | Contenido |
|---|---|
| `datos/construir.py` | Descarga OpenStreetMap y arma el grafo |
| `src/grafo.ts` | Ruteo, con sentidos de tránsito y medio de transporte |
| `src/trafico.ts` | Modelo de tráfico, fácil de ajustar |
| `src/deptos.ts` | Filtros, orden y cercanía |
| `src/mapa.ts`, `src/main.ts` | Mapa e interfaz |

Para actualizar las calles y los servicios, ejecuta el flujo *Actualizar datos de
OpenStreetMap* en GitHub Actions.

## Límites

- **El tráfico es una estimación, no una medición.** Aplica un recargo según la hora y el
  tipo de calle, con más peso en los puentes del Biobío.
- **Los avisos no se descargan solos.** Los portales bloquean la lectura automática o
  prohíben republicar sus avisos, así que se agregan a mano o por CSV.
- No incluye micros ni Biotrén.
- Los puntos de interés dependen de lo registrado en OpenStreetMap, y su distancia a pie
  se aproxima en línea recta más un 30 %.

## Desarrollo

```bash
npm run format:check && npm run lint && npm test && npm run build
pip install ruff mypy pytest && ruff check . && mypy && pytest
```

Mapa base y satélite © Esri y sus proveedores. Calles y lugares © [colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright),
bajo licencia ODbL.
