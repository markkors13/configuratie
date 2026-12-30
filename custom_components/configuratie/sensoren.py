"""Gedeelde sensoren (zonder Home Assistant, dus te testen).

Elke integratie houdt haar eigen, volledige instelling en werkt dus ook zonder
Configuratie. Configuratie onthoudt per rol de gedeelde sensor. Wijzigt die, dan
gaat de nieuwe naar elke integratie die de oude gebruikte. Een integratie met een
andere sensor wijkt bewust af en blijft zoals ze is.

`instellingen` is overal {domein: {"data": {...}, "options": {...}}}: een kopie van
de config entries. De functies passen die kopie aan en geven terug welke domeinen
wijzigden.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Any

Instellingen = dict[str, dict[str, dict[str, Any]]]


@dataclass(frozen=True)
class Veld:
    """Waar een integratie de sensor bewaart; een lijst bevat er meer."""

    domein: str
    sleutel: str
    plek: str = "data"
    lijst: bool = False


@dataclass(frozen=True)
class Rol:
    naam: str
    groep: str
    soort: str
    velden: tuple[Veld, ...]
    # Eigenaar: stel je in die integratie in; de velden volgen vanzelf.
    bron: Veld | None = None
    # Wat een integratie gebruikt als haar veld ontbreekt.
    standaard: Any = None


def _v(sleutel: str, *domeinen: str) -> tuple[Veld, ...]:
    return tuple(Veld(d, sleutel) for d in domeinen)


_SOLCAST = (
    Veld("laadplanner", "solcast_entiteiten", "options", lijst=True),
    Veld("zonnepanelen", "prognose", lijst=True),
)
_ZEKERING = tuple(Veld(d, "hoofdzekering_a", "options") for d in ("energie", "zonnepanelen"))


def _van(domein: str, sleutel: str, naam: str, *velden: Veld) -> Rol:
    return Rol(naam, domein, "overgenomen", velden, bron=Veld(domein, sleutel))


ROLLEN: dict[str, Rol] = {
    "net_vermogen": Rol(
        "Netvermogen", "net", "vermogen",
        (*_v("net_vermogen", "energie", "laadplanner", "woning", "zonnepanelen"), Veld("warmtepomp", "netvermogen")),
    ),
    **{
        f"fase_vermogen_{n}": Rol(
            f"Vermogen fase {n}", "net", "vermogen", _v(f"fase_vermogen_{n}", "energie", "zonnepanelen")
        )
        for n in (1, 2, 3)
    },
    **{
        f"fase_stroom_{n}": Rol(
            f"Stroom fase {n}", "net", "stroom", _v(f"fase_stroom_{n}", "energie", "zonnepanelen")
        )
        for n in (1, 2, 3)
    },
    "hoofdzekering": Rol("Hoofdzekering", "net", "ampere", _ZEKERING, standaard=25),
    "thuisverbruik": Rol(
        "Thuisverbruik", "net", "vermogen", _v("thuisverbruik", "energie", "woning", "zonnepanelen")
    ),
    "pv_vermogen": Rol(
        "Vermogen zonnepanelen", "zon", "vermogen",
        (*_v("pv_vermogen", "laadplanner", "zonnepanelen"), *_v("zon_vermogen", "energie", "woning")),
    ),
    "pv_energie": Rol(
        "Opbrengst zonnepanelen", "zon", "energie",
        (Veld("zonnepanelen", "pv_energie"), Veld("woning", "energie_zon")),
    ),
    "water_totaal": Rol("Watermeter: stand", "water", "water", _v("water_totaal", "energie", "woning")),
    "water_doorstroming": Rol(
        "Watermeter: doorstroming", "water", "doorstroming", _v("water_doorstroming", "energie", "woning")
    ),
    "weer": Rol("Weer", "weer", "weer", _v("weer", "warmtepomp", "woning")),
    "zon_dag_1": Rol(
        "Vandaag", "verwachting", "energie", (*_SOLCAST, Veld("woning", "zon_verwacht"))
    ),
    "zon_dag_2": Rol("Morgen", "verwachting", "energie", _SOLCAST),
    **{f"zon_dag_{n}": Rol(f"Dag {n}", "verwachting", "energie", _SOLCAST) for n in range(3, 8)},
    # Van één apparaat: de eigen integratie is de baas.
    "laadpaal_energie": _van("laadplanner", "peblar_energie_totaal", "Laadpaal: energie totaal", Veld("woning", "energie_auto")),
    "laadpaal_vermogen": _van("laadplanner", "peblar_vermogen", "Laadpaal: vermogen", Veld("woning", "auto_laadvermogen")),
    "laadpaal_status": _van("laadplanner", "peblar_status", "Laadpaal: status", Veld("woning", "auto_laadt"), Veld("woning", "auto_verbonden")),
    "auto_bereik": _van("laadplanner", "auto_bereik", "Auto: bereik", Veld("woning", "auto_bereik")),
    "boiler": _van("warmtepomp", "boiler", "Boilertemperatuur", Veld("woning", "boiler")),
    "binnen": _van("warmtepomp", "binnen", "Binnentemperatuur", Veld("woning", "binnen")),
    "compressor": _van("warmtepomp", "compressor", "Compressor", Veld("woning", "wp_compressor")),
    "wp_status": _van("warmtepomp", "status", "Status", Veld("woning", "wp_status")),
    "wp_vermogen": _van("warmtepomp", "vermogen", "Vermogen", Veld("woning", "wp_vermogen"), Veld("zonnepanelen", "warmtepomp_vermogen")),
    "energie_verwarming": _van("warmtepomp", "energie_verwarming", "Energie verwarming", Veld("woning", "energie_verwarming")),
    "energie_warm_water": _van("warmtepomp", "energie_warm_water", "Energie warm water", Veld("woning", "energie_warm_water")),
    "energie_koelen": _van("warmtepomp", "energie_koelen", "Energie koelen", Veld("woning", "energie_koelen")),
}

EENHEDEN = {
    "vermogen": ("W", "kW"),
    "stroom": ("A",),
    "energie": ("Wh", "kWh", "MWh"),
    "water": ("m³", "L"),
    "doorstroming": ("L/min", "L/h", "m³/h"),
}


def _lees(instellingen: Instellingen, veld: Veld) -> Any:
    deel = instellingen.get(veld.domein, {}).get(veld.plek, {})
    return deel.get(veld.sleutel)


def _eigen(instellingen: Instellingen, rol: Rol, veld: Veld) -> Any:
    waarde = _lees(instellingen, veld)
    return rol.standaard if waarde is None and not veld.lijst else waarde


def _volgt(instellingen: Instellingen, rol: Rol, veld: Veld, gedeeld: Any) -> bool:
    if gedeeld is None:
        return False
    eigen = _eigen(instellingen, rol, veld)
    return gedeeld in (eigen or ()) if veld.lijst else eigen == gedeeld


def _dag(rol_id: str) -> int:
    return int(rol_id.removeprefix("zon_dag_")) - 1


def _zet(instellingen: Instellingen, rol_id: str, veld: Veld, oud: Any, nieuw: Any) -> None:
    deel = instellingen[veld.domein][veld.plek]
    if not veld.lijst:
        deel[veld.sleutel] = nieuw
        return
    lijst = list(deel.get(veld.sleutel) or [])
    if nieuw in lijst:
        return
    plek = lijst.index(oud) if oud in lijst else _dag(rol_id)
    lijst[plek : plek + 1] = [nieuw]
    deel[veld.sleutel] = lijst


def vul_aan(waarden: dict[str, Any], instellingen: Instellingen) -> bool:
    """Neem voor een rol zonder gedeelde sensor over wat de meeste integraties gebruiken."""
    gewijzigd = False
    for rol_id, rol in ROLLEN.items():
        if waarden.get(rol_id) is not None or rol.bron is not None:
            continue
        gevonden = []
        for veld in rol.velden:
            if veld.domein not in instellingen:
                continue
            eigen = _eigen(instellingen, rol, veld)
            if veld.lijst:
                eigen = eigen[_dag(rol_id)] if eigen and len(eigen) > _dag(rol_id) else None
            if eigen is not None:
                gevonden.append(eigen)
        if gevonden:
            waarden[rol_id] = Counter(gevonden).most_common(1)[0][0]
            gewijzigd = True
    return gewijzigd


def _verspreid(instellingen: Instellingen, rol_id: str, oud: Any, nieuw: Any) -> set[str]:
    rol = ROLLEN[rol_id]
    geraakt = set()
    for veld in rol.velden:
        if veld.domein in instellingen and _volgt(instellingen, rol, veld, oud):
            _zet(instellingen, rol_id, veld, oud, nieuw)
            geraakt.add(veld.domein)
    return geraakt


def wijzig(waarden: dict[str, Any], instellingen: Instellingen, rol_id: str, nieuw: Any) -> set[str]:
    """Kies een andere gedeelde sensor; ValueError als dat niet kan."""
    rol = ROLLEN.get(rol_id)
    if rol is None or rol.bron is not None:
        raise ValueError("Deze sensor is hier niet in te stellen")
    if rol.groep == "verwachting":
        for ander, waarde in waarden.items():
            if ander != rol_id and waarde == nieuw and ROLLEN[ander].groep == rol.groep:
                raise ValueError(f"Deze sensor is al gekozen bij {ROLLEN[ander].naam}")
    oud = waarden.get(rol_id)
    waarden[rol_id] = nieuw
    return set() if oud == nieuw else _verspreid(instellingen, rol_id, oud, nieuw)


def maak_gelijk(waarden: dict[str, Any], instellingen: Instellingen, rol_id: str, domein: str) -> set[str]:
    """Laat een integratie die afwijkt weer de gedeelde sensor gebruiken."""
    rol = ROLLEN.get(rol_id)
    gedeeld = waarden.get(rol_id)
    if rol is None or gedeeld is None or domein not in instellingen:
        raise ValueError("Deze sensor is hier niet in te stellen")
    geraakt = set()
    for veld in rol.velden:
        if veld.domein == domein and not _volgt(instellingen, rol, veld, gedeeld):
            _zet(instellingen, rol_id, veld, None, gedeeld)
            geraakt.add(domein)
    return geraakt


def volg_bronnen(waarden: dict[str, Any], instellingen: Instellingen) -> tuple[bool, set[str]]:
    """Verwerk een andere sensor in Warmtepomp of Laadplanner.

    Geeft terug of `waarden` wijzigde, en welke integraties meegingen.
    """
    gewijzigd, geraakt = False, set()
    for rol_id, rol in ROLLEN.items():
        if rol.bron is None or not (nieuw := _lees(instellingen, rol.bron)):
            continue
        oud = waarden.get(rol_id)
        if nieuw == oud:
            continue
        waarden[rol_id] = nieuw
        gewijzigd = True
        geraakt |= _verspreid(instellingen, rol_id, oud, nieuw)
    return gewijzigd, geraakt


def overzicht(waarden: dict[str, Any], instellingen: Instellingen) -> list[dict[str, Any]]:
    """Per rol de gedeelde sensor en wat elke integratie ermee doet."""
    uit = []
    for rol_id, rol in ROLLEN.items():
        gedeeld = waarden.get(rol_id)
        gebruikers: dict[str, dict[str, Any]] = {}
        for veld in rol.velden:
            if veld.domein not in instellingen:
                continue
            volgt = _volgt(instellingen, rol, veld, gedeeld)
            eigen = _eigen(instellingen, rol, veld)
            eerder = gebruikers.get(veld.domein)
            if eerder is None or eerder["volgt"]:
                gebruikers[veld.domein] = {
                    "domein": veld.domein,
                    "volgt": volgt,
                    "eigen": None if volgt or veld.lijst else eigen,
                }
        if not gebruikers and gedeeld is None:
            continue
        uit.append(
            {
                "id": rol_id,
                "naam": rol.naam,
                "groep": rol.groep,
                "soort": rol.soort,
                "bron": rol.bron.domein if rol.bron else None,
                "waarde": gedeeld,
                "gebruikers": list(gebruikers.values()),
            }
        )
    return uit


def past(soort: str, entity_id: str, eenheid: str | None, eenheid_nu: str | None) -> bool:
    """Of een entiteit deze rol kan vervullen.

    De eenheid moet gelijk zijn aan die van de huidige sensor: niet elke
    integratie rekent om, en W en kW verwisselen zou het laden ontregelen.
    """
    if soort == "weer":
        return entity_id.startswith("weather.")
    if not entity_id.startswith("sensor.") or eenheid not in EENHEDEN.get(soort, ()):
        return False
    return eenheid_nu not in EENHEDEN[soort] or eenheid == eenheid_nu
