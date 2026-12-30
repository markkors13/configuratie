"""Tarieven met een ingangsdatum (zonder Home Assistant, zodat het te testen is).

De gegevens zijn gewone dicts en lijsten, want zo staan ze in de opslag en zo
lezen andere integraties ze:

    {"tarieven": {"stroom": [...], "teruglevering": [...], "gas": [...], "water": [...]},
     "maandbedragen": {"energie": {"bedrag": 100.0, "vanaf": "2027-01-01"}, "water": None}}

Elk tarief heeft `vanaf` (ISO-datum, of None voor "van het begin af"). De
lijsten staan op datum, oudste eerst; het oudste tarief geldt ook voor de tijd
ervoor. Bedragen zijn inclusief btw. `vast_jaar` None betekent: niet bekend.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
import math
import re
from typing import Any

SOORTEN = ("stroom", "teruglevering", "gas", "water")
CONTRACTEN = ("energie", "water")

# Buiten deze grenzen is het een typefout (bijvoorbeeld een vergeten komma).
MAX_PRIJS = 25.0
MAX_VAST_JAAR = 10_000.0
MAX_MAANDBEDRAG = 5_000.0

_ENTITEIT = re.compile(r"sensor\.[a-z0-9_]+")


def leeg() -> dict[str, Any]:
    return {
        "tarieven": {soort: [] for soort in SOORTEN},
        "maandbedragen": {contract: None for contract in CONTRACTEN},
    }


def _bedrag(
    waarde: Any, naam: str, grens: float, *, negatief: bool = False, verplicht: bool = True
) -> float | None:
    if waarde is None or waarde == "":
        if verplicht:
            raise ValueError(f"Vul {naam} in")
        return None
    if isinstance(waarde, bool):
        raise ValueError(f"{naam} is geen getal")
    try:
        getal = float(waarde)
    except (TypeError, ValueError):
        raise ValueError(f"{naam} is geen getal") from None
    if not math.isfinite(getal) or abs(getal) > grens:
        raise ValueError(f"{naam} is te groot; controleer de komma")
    if getal < 0 and not negatief:
        raise ValueError(f"{naam} mag niet negatief zijn")
    return getal


def _datum(waarde: Any) -> str | None:
    if waarde is None or waarde == "":
        return None
    try:
        return date.fromisoformat(str(waarde)).isoformat()
    except ValueError:
        raise ValueError("De ingangsdatum is ongeldig") from None


def _tarief(soort: str, ruw: Any) -> dict[str, Any]:
    if not isinstance(ruw, dict):
        raise ValueError("Ongeldig tarief")
    tarief: dict[str, Any] = {"vanaf": _datum(ruw.get("vanaf"))}
    if soort == "teruglevering":
        wijze = ruw.get("wijze")
        if wijze == "salderen":
            return {**tarief, "wijze": "salderen"}
        if wijze != "vast":
            raise ValueError("Kies salderen of een vaste vergoeding")
        return {
            **tarief,
            "wijze": "vast",
            "vergoeding": _bedrag(ruw.get("vergoeding"), "de vergoeding", MAX_PRIJS),
            "kosten": _bedrag(ruw.get("kosten") or 0, "de terugleverkosten", MAX_PRIJS),
        }
    vast_jaar = _bedrag(
        ruw.get("vast_jaar"), "de vaste kosten", MAX_VAST_JAAR, negatief=True, verplicht=False
    )
    wijze = ruw.get("wijze", "vast")
    if wijze == "dynamisch" and soort != "water":
        entiteit = str(ruw.get("prijs_entiteit") or "")
        if not _ENTITEIT.fullmatch(entiteit):
            raise ValueError("Kies de sensor met de actuele prijs")
        return {
            **tarief,
            "wijze": "dynamisch",
            "prijs_entiteit": entiteit,
            "opslag": _bedrag(ruw.get("opslag") or 0, "de opslag", MAX_PRIJS, negatief=True),
            "belasting": _bedrag(ruw.get("belasting") or 0, "de belasting", MAX_PRIJS),
            "vast_jaar": vast_jaar,
        }
    if wijze != "vast":
        raise ValueError("Kies een vast of dynamisch tarief")
    return {
        **tarief,
        "wijze": "vast",
        "prijs": _bedrag(ruw.get("prijs"), "de prijs", MAX_PRIJS),
        "vast_jaar": vast_jaar,
    }


def controleer(ruw: Any) -> dict[str, Any]:
    """Instellingen uit het paneel of de opslag, gecontroleerd en op volgorde.

    ValueError met een leesbare melding als er iets niet klopt.
    """
    if not isinstance(ruw, dict):
        raise ValueError("Ongeldige instellingen")
    resultaat = leeg()
    for soort in SOORTEN:
        lijst = [_tarief(soort, t) for t in (ruw.get("tarieven") or {}).get(soort) or []]
        datums = [t["vanaf"] for t in lijst]
        if len(set(datums)) != len(datums):
            raise ValueError(f"Er zijn twee tarieven voor {soort} met dezelfde ingangsdatum")
        resultaat["tarieven"][soort] = sorted(lijst, key=lambda t: t["vanaf"] or "")
    for contract in CONTRACTEN:
        item = (ruw.get("maandbedragen") or {}).get(contract) or {}
        bedrag = _bedrag(item.get("bedrag"), "het maandbedrag", MAX_MAANDBEDRAG, verplicht=False)
        if bedrag:
            resultaat["maandbedragen"][contract] = {
                "bedrag": bedrag,
                "vanaf": _datum(item.get("vanaf")),
            }
    return resultaat


def geldend(lijst: list[dict[str, Any]], dag: date) -> dict[str, Any] | None:
    """Het tarief dat op `dag` geldt; voor het oudste tarief het oudste."""
    if not lijst:
        return None
    iso = dag.isoformat()
    return next((t for t in reversed(lijst) if (t["vanaf"] or "") <= iso), lijst[0])


def prijs(
    tarieven: dict[str, list[dict[str, Any]]],
    soort: str,
    dag: date,
    lees: Callable[[str], float | None],
) -> float | None:
    """De prijs per kWh of m³ op `dag`; None als die (nu) niet bekend is.

    `lees` geeft de actuele waarde van een prijssensor. Voor teruglevering is
    het de vergoeding min de kosten, of met salderen de stroomprijs.
    """
    tarief = geldend(tarieven[soort], dag)
    if tarief is None:
        return None
    if tarief["wijze"] == "salderen":
        return prijs(tarieven, "stroom", dag, lees)
    if soort == "teruglevering":
        return tarief["vergoeding"] - tarief["kosten"]
    if tarief["wijze"] == "dynamisch":
        basis = lees(tarief["prijs_entiteit"])
        return None if basis is None else basis + tarief["opslag"] + tarief["belasting"]
    return tarief["prijs"]


def bronnen(tarieven: dict[str, list[dict[str, Any]]]) -> set[str]:
    """Alle prijssensoren die een dynamisch tarief gebruikt."""
    return {
        t["prijs_entiteit"]
        for soort in ("stroom", "gas")
        for t in tarieven[soort]
        if t["wijze"] == "dynamisch"
    }
