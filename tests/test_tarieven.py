from datetime import date

import pytest

from custom_components.configuratie.tarieven import bronnen, controleer, geldend, leeg, prijs

DYN = {"vanaf": None, "wijze": "dynamisch", "prijs_entiteit": "sensor.markt", "opslag": 0.02, "belasting": 0.11}
VAST = {"vanaf": "2027-01-01", "wijze": "vast", "prijs": 0.25, "vast_jaar": -60}
OUD, NIEUW = date(2026, 12, 31), date(2027, 1, 1)


def _instellingen(**tarieven):
    return {"tarieven": tarieven}


def _voorbeeld():
    return controleer(
        _instellingen(
            stroom=[VAST, DYN],
            teruglevering=[
                {"vanaf": "2027-01-01", "wijze": "vast", "vergoeding": 0.06, "kosten": 0.04},
                {"vanaf": None, "wijze": "salderen"},
            ],
            water=[{"vanaf": "2027-01-01", "prijs": 2, "vast_jaar": 58}],
        )
    )["tarieven"]


def test_leeg_is_geldig():
    assert controleer({}) == leeg()
    assert controleer(leeg()) == leeg()
    assert prijs(leeg()["tarieven"], "stroom", OUD, lambda _: 1.0) is None


def test_volgorde_en_nogmaals_controleren_verandert_niets():
    tarieven = _voorbeeld()
    assert [t["vanaf"] for t in tarieven["stroom"]] == [None, "2027-01-01"]
    assert controleer(_instellingen(**tarieven))["tarieven"] == tarieven


def test_overgang_op_de_ingangsdatum():
    tarieven = _voorbeeld()
    lees = {"sensor.markt": 0.10}.get
    assert prijs(tarieven, "stroom", OUD, lees) == pytest.approx(0.23)
    assert prijs(tarieven, "stroom", NIEUW, lees) == 0.25
    # Salderen: teruglevering is de stroomprijs waard.
    assert prijs(tarieven, "teruglevering", OUD, lees) == pytest.approx(0.23)
    assert prijs(tarieven, "teruglevering", NIEUW, lees) == pytest.approx(0.02)


def test_oudste_tarief_geldt_ook_ervoor():
    tarieven = _voorbeeld()
    assert prijs(tarieven, "water", date(2020, 1, 1), lambda _: None) == 2
    assert geldend(tarieven["water"], date(2020, 1, 1))["vanaf"] == "2027-01-01"


def test_onbekende_marktprijs_is_geen_nul():
    tarieven = _voorbeeld()
    assert prijs(tarieven, "stroom", OUD, lambda _: None) is None
    assert prijs(tarieven, "teruglevering", OUD, lambda _: None) is None
    assert prijs(tarieven, "stroom", OUD, lambda _: 0.0) == pytest.approx(0.13)
    assert prijs(tarieven, "stroom", OUD, lambda _: -0.3) == pytest.approx(-0.17)


def test_bronnen():
    assert bronnen(_voorbeeld()) == {"sensor.markt"}


def test_vaste_kosten_onbekend_is_geen_nul():
    lijst = controleer(_instellingen(gas=[{"wijze": "vast", "prijs": 1}, {**VAST, "vast_jaar": 0}]))
    assert [t["vast_jaar"] for t in lijst["tarieven"]["gas"]] == [None, 0]


@pytest.mark.parametrize(
    "tarieven",
    [
        {"stroom": [VAST, VAST]},
        {"stroom": [{**VAST, "vanaf": "2027-02-30"}]},
        {"stroom": [{**VAST, "prijs": 26347}]},
        {"stroom": [{**VAST, "prijs": -0.1}]},
        {"stroom": [{**VAST, "prijs": None}]},
        {"stroom": [{**VAST, "prijs": "nan"}]},
        {"stroom": [{**DYN, "prijs_entiteit": ""}]},
        {"water": [{**DYN}]},
        {"teruglevering": [{"wijze": "vast", "kosten": 0.03}]},
        {"teruglevering": [{"wijze": "iets"}]},
        {"gas": ["x"]},
    ],
)
def test_ongeldig(tarieven):
    with pytest.raises(ValueError):
        controleer(_instellingen(**tarieven))


def test_maandbedragen():
    r = controleer({"maandbedragen": {"energie": {"bedrag": 150, "vanaf": "2027-01-01"}, "water": {"bedrag": 0}}})
    assert r["maandbedragen"] == {"energie": {"bedrag": 150.0, "vanaf": "2027-01-01"}, "water": None}
