import pytest
from construir import (
    CLASES,
    categoria,
    construir_red,
    construir_servicios,
    mayor_componente,
    sentido,
)


def nodo(id_: int, lat: float, lon: float) -> dict:
    return {"type": "node", "id": id_, "lat": lat, "lon": lon}


def via(nodos: list[int], **etiquetas: str) -> dict:
    return {"type": "way", "nodes": nodos, "tags": {"highway": "residential"} | etiquetas}


@pytest.mark.parametrize(
    ("etiquetas", "esperado"),
    [
        ({"highway": "residential"}, 0),
        ({"highway": "residential", "oneway": "yes"}, 1),
        ({"highway": "residential", "oneway": "-1"}, -1),
        ({"highway": "motorway"}, 1),
        ({"highway": "tertiary", "junction": "roundabout"}, 1),
        ({"highway": "motorway_link", "oneway": "no"}, 0),
    ],
)
def test_sentido(etiquetas: dict[str, str], esperado: int) -> None:
    assert sentido(etiquetas) == esperado


def test_mayor_componente_descarta_calles_sin_retorno() -> None:
    # 1 ⇄ 2 ⇄ 3, y desde 3 se llega a 4 sin poder volver
    assert mayor_componente([(1, 2, 0), (2, 3, 0), (3, 4, 1)]) == {1, 2, 3}


def test_red_corta_en_los_cruces_y_guarda_la_forma() -> None:
    nodos = [nodo(i, -36.8, -73.0 + i / 1000) for i in range(5)] + [
        nodo(9, -36.79, -72.998)
    ]
    red = construir_red([*nodos, via([0, 1, 2, 3, 4], maxspeed="10"), via([2, 9])])
    assert len(red["nodos"]) == 4
    assert len(red["aristas"]) == 3
    primera = red["aristas"][0]
    assert primera[2:5] == [CLASES.index("local"), 10, 0]
    assert primera[5] == pytest.approx(178, abs=1)
    assert primera[6] == [-36.8, -72.999]


def test_red_invierte_el_sentido_contrario() -> None:
    nodos = [nodo(1, -36.8, -73.0), nodo(2, -36.8, -73.01)]
    red = construir_red([*nodos, via([1, 2]), via([1, 2], oneway="-1")])
    contraria = next(a for a in red["aristas"] if a[4] == 1)
    assert red["nodos"][contraria[0]] == [-36.8, -73.01]


def test_puente_largo_tiene_su_propia_clase() -> None:
    nodos = [nodo(1, -36.8, -73.0), nodo(2, -36.8, -73.02)]
    red = construir_red([*nodos, via([1, 2], highway="trunk", bridge="yes")])
    assert red["aristas"][0][2] == CLASES.index("puente")


def test_categorias() -> None:
    assert categoria({"amenity": "school"}) == "colegio"
    assert categoria({"shop": "mall"}) == "mall"
    assert categoria({"shop": "bakery"}) is None


def test_servicios_sin_duplicados() -> None:
    farmacia = {"tags": {"amenity": "pharmacy", "name": "Cruz"}}
    servicios = construir_servicios(
        [
            {**farmacia, "lat": -36.8, "lon": -73.0},
            {**farmacia, "center": {"lat": -36.8001, "lon": -73.0}},
            {**farmacia, "lat": -36.9, "lon": -73.0},
        ]
    )
    assert len(servicios) == 2
