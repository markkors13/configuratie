"""Gedeelde sensoren: overnemen, verspreiden, afwijken en volgen."""

from copy import deepcopy

import pytest

from custom_components.configuratie.sensoren import (
    ROLLEN, maak_gelijk, overzicht, past, volg_bronnen, vul_aan, wijzig,
)

SOLCAST = [f"sensor.zon_{n}" for n in range(1, 8)]


@pytest.fixture
def inst():
    return deepcopy({
        "energie": {"data": {"net_vermogen": "sensor.p1", "zon_vermogen": "sensor.pv", "fase_stroom_1": "sensor.l1"}, "options": {"hoofdzekering_a": 25, "water_tarief": 1}},
        "laadplanner": {"data": {"net_vermogen": "sensor.p1", "pv_vermogen": "sensor.pv", "auto_bereik": "sensor.bereik", "peblar_status": "sensor.paal"}, "options": {"solcast_entiteiten": SOLCAST}},
        "warmtepomp": {"data": {"netvermogen": "sensor.p1", "boiler": "sensor.boiler", "weer": "weather.a"}, "options": {}},
        "woning": {"data": {"net_vermogen": "sensor.anders", "zon_verwacht": "sensor.zon_1", "boiler": "sensor.boiler", "weer": "weather.a", "auto_laadt": "sensor.paal", "auto_verbonden": "sensor.paal", "auto_bereik": "sensor.eigen"}, "options": {}},
        "zonnepanelen": {"data": {"net_vermogen": "sensor.p1", "prognose": SOLCAST, "fase_stroom_1": "sensor.l1"}, "options": {}},
    })


@pytest.fixture
def waarden(inst):
    w = {}
    vul_aan(w, inst)
    volg_bronnen(w, inst)
    return w


def _gebruik(waarden, inst, rol):
    regel = next(r for r in overzicht(waarden, inst) if r["id"] == rol)
    return {g["domein"]: g["volgt"] for g in regel["gebruikers"]}


def test_overnemen_verandert_geen_integratie(inst):
    voor = deepcopy(inst)
    w = {}
    assert vul_aan(w, inst)
    assert volg_bronnen(w, inst) == (True, set())
    assert inst == voor
    assert w["net_vermogen"] == "sensor.p1"  # de meeste stemmen
    assert w["hoofdzekering"] == 25  # Zonnepanelen heeft hem niet ingevuld
    assert [w[f"zon_dag_{n}"] for n in range(1, 8)] == SOLCAST
    assert not vul_aan(w, inst) and volg_bronnen(w, inst) == (False, set())


def test_wijzigen_gaat_naar_volgers_en_niet_naar_afwijkers(waarden, inst):
    assert wijzig(waarden, inst, "net_vermogen", "sensor.nieuw") == {"energie", "laadplanner", "warmtepomp", "zonnepanelen"}
    assert inst["warmtepomp"]["data"]["netvermogen"] == "sensor.nieuw"
    assert inst["woning"]["data"]["net_vermogen"] == "sensor.anders"
    assert inst["energie"]["data"]["zon_vermogen"] == "sensor.pv"
    assert _gebruik(waarden, inst, "net_vermogen")["woning"] is False


def test_gelijk_maken(waarden, inst):
    assert maak_gelijk(waarden, inst, "net_vermogen", "woning") == {"woning"}
    assert all(_gebruik(waarden, inst, "net_vermogen").values())
    assert maak_gelijk(waarden, inst, "net_vermogen", "woning") == set()
    with pytest.raises(ValueError):
        maak_gelijk(waarden, inst, "net_vermogen", "media")


def test_zelfde_waarde_herlaadt_niets(waarden, inst):
    assert wijzig(waarden, inst, "net_vermogen", "sensor.p1") == set()


def test_leeg_veld_blijft_leeg(waarden, inst):
    # Zonnepanelen heeft geen pv_vermogen gekoppeld.
    assert "zonnepanelen" not in wijzig(waarden, inst, "pv_vermogen", "sensor.pv2")
    assert "pv_vermogen" not in inst["zonnepanelen"]["data"]


def test_verwachting_in_lijsten_en_los_veld(waarden, inst):
    assert wijzig(waarden, inst, "zon_dag_1", "sensor.x") == {"laadplanner", "zonnepanelen", "woning"}
    assert inst["laadplanner"]["options"]["solcast_entiteiten"] == ["sensor.x", *SOLCAST[1:]]
    assert inst["zonnepanelen"]["data"]["prognose"] == ["sensor.x", *SOLCAST[1:]]
    assert inst["woning"]["data"]["zon_verwacht"] == "sensor.x"
    with pytest.raises(ValueError, match="Dag 3"):
        wijzig(waarden, inst, "zon_dag_2", "sensor.zon_3")


def test_lijst_in_andere_volgorde(waarden, inst):
    inst["zonnepanelen"]["data"]["prognose"] = SOLCAST[::-1]
    wijzig(waarden, inst, "zon_dag_1", "sensor.x")
    assert inst["zonnepanelen"]["data"]["prognose"] == [*SOLCAST[:0:-1], "sensor.x"]


def test_hoofdzekering_ook_waar_hij_niet_was_ingevuld(waarden, inst):
    assert wijzig(waarden, inst, "hoofdzekering", 35) == {"energie", "zonnepanelen"}
    assert inst["zonnepanelen"]["options"] == {"hoofdzekering_a": 35}
    assert inst["energie"]["options"] == {"hoofdzekering_a": 35, "water_tarief": 1}


def test_bron_gewijzigd_volgers_gaan_mee(waarden, inst):
    inst["laadplanner"]["data"].update(peblar_status="sensor.paal2", auto_bereik="sensor.bereik2")
    assert volg_bronnen(waarden, inst) == (True, {"woning"})
    assert inst["woning"]["data"]["auto_laadt"] == inst["woning"]["data"]["auto_verbonden"] == "sensor.paal2"
    assert inst["woning"]["data"]["auto_bereik"] == "sensor.eigen"  # week al af
    with pytest.raises(ValueError):
        wijzig(waarden, inst, "laadpaal_status", "sensor.y")


def test_ontbrekende_integratie(inst):
    for domein in ("laadplanner", "warmtepomp", "zonnepanelen"):
        del inst[domein]
    w = {}
    vul_aan(w, inst)
    assert volg_bronnen(w, inst) == (False, set())
    assert wijzig(w, inst, "fase_stroom_1", "sensor.l9") == {"energie"}
    assert {g for r in overzicht(w, inst) for g in _gebruik(w, inst, r["id"])} == {"energie", "woning"}


def test_eenheid_moet_passen():
    assert past("vermogen", "sensor.a", "W", "W")
    assert not past("vermogen", "sensor.a", "kW", "W")
    assert past("vermogen", "sensor.a", "kW", None)
    assert not past("stroom", "sensor.a", "W", None)
    assert past("weer", "weather.a", None, None) and not past("weer", "sensor.a", None, None)
    assert not past("ampere", "sensor.a", "A", None)


def test_watermeter_overnemen_en_koppelen(inst):
    inst["energie"]["data"] |= {"water_totaal": "sensor.w", "water_doorstroming": "sensor.wd"}
    w = {}
    vul_aan(w, inst)
    assert (w["water_totaal"], w["water_doorstroming"]) == ("sensor.w", "sensor.wd")
    # Woning had hem nog niet: pas na Gelijkmaken.
    assert "water_totaal" not in inst["woning"]["data"]
    assert _gebruik(w, inst, "water_totaal") == {"energie": True, "woning": False}
    assert maak_gelijk(w, inst, "water_totaal", "woning") == {"woning"}
    assert wijzig(w, inst, "water_totaal", "sensor.w2") == {"energie", "woning"}
    assert inst["woning"]["data"]["water_totaal"] == "sensor.w2"
    assert past("water", "sensor.a", "m³", "m³") and not past("water", "sensor.a", "L", "m³")
    assert past("doorstroming", "sensor.a", "L/min", None) and not past("doorstroming", "sensor.a", "m³", None)


def test_velden_uniek():
    velden = [(v.domein, v.plek, v.sleutel) for r in ROLLEN.values() for v in r.velden if not v.lijst]
    assert len(velden) == len(set(velden))
