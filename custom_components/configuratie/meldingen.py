"""Welke telefoon krijgt welke melding (zonder Home Assistant, dus te testen).

Integraties melden hun soorten aan in `hass.data["configuratie_meldingen"]`:

    {"laadplanner": {"naam": "Laadplanner",
                     "soorten": {"boost": {"naam": "Boost klaar", "uitleg": "…"}},
                     "start": {"notify.mobile_app_x": {"aan": True, "soorten": ["boost"]}}}}

`start` zijn de keuzes die de integratie zelf nog had; die gelden de eerste keer.
De keuzes staan daarna hier, in een dict (de "stand"):

    {"telefoons": {"notify.mobile_app_x": {"aan": True, "soorten": {"laadplanner": ["boost"]}}},
     "gekend": {"laadplanner": ["boost"]}}

Een telefoon die er niet in staat, krijgt niets. `gekend` zijn de soorten die al
eens zijn aangemeld; daaraan is een nieuwe soort te herkennen.
"""

from __future__ import annotations

from collections.abc import Collection
from typing import Any


def leeg() -> dict[str, Any]:
    return {"telefoons": {}, "gekend": {}}


def _soorten(ruw: Any) -> dict[str, list[str]]:
    if not isinstance(ruw, dict):
        return {}
    return {
        str(domein): list(dict.fromkeys(s for s in lijst if isinstance(s, str)))
        for domein, lijst in ruw.items()
        if isinstance(lijst, (list, tuple))
    }


def lees(ruw: Any) -> dict[str, Any]:
    """Stand uit de opslag. Wat niet leesbaar is, telt als niet gekozen."""
    if not isinstance(ruw, dict):
        return leeg()
    telefoons = ruw.get("telefoons")
    return {
        "telefoons": {
            str(dienst): {"aan": item.get("aan") is True, "soorten": _soorten(item.get("soorten"))}
            for dienst, item in (telefoons if isinstance(telefoons, dict) else {}).items()
            if isinstance(item, dict)
        },
        "gekend": _soorten(ruw.get("gekend")),
    }


def neem_over(stand: dict[str, Any], register: dict[str, Any]) -> bool:
    """Verwerk nieuw aangemelde integraties en soorten; True als er iets wijzigde.

    Een nieuwe integratie brengt haar eigen keuzes mee. Een nieuwe soort gaat aan
    voor elke telefoon die al iets van die integratie krijgt.
    """
    gewijzigd = False
    for domein, aanmelding in register.items():
        soorten = list(aanmelding["soorten"])
        gekend = stand["gekend"].get(domein)
        if gekend is None:
            for dienst, item in (aanmelding.get("start") or {}).items():
                if not isinstance(item, dict) or item.get("aan") is not True:
                    continue
                telefoon = stand["telefoons"].setdefault(dienst, {"aan": True, "soorten": {}})
                telefoon["soorten"][domein] = [s for s in soorten if s in (item.get("soorten") or ())]
        elif nieuw := [s for s in soorten if s not in gekend]:
            for telefoon in stand["telefoons"].values():
                if huidig := telefoon["soorten"].get(domein):
                    telefoon["soorten"][domein] = [*huidig, *nieuw]
        else:
            continue
        stand["gekend"][domein] = list(dict.fromkeys([*(gekend or []), *soorten]))
        gewijzigd = True
    return gewijzigd


def zet_telefoon(stand: dict[str, Any], register: dict[str, Any], dienst: str, aan: bool) -> None:
    """Telefoon aan of uit. Aan zonder één vinkje: alle meldingen aangevinkt."""
    telefoon = stand["telefoons"].setdefault(dienst, {"aan": aan, "soorten": {}})
    telefoon["aan"] = aan
    if aan and not any(telefoon["soorten"].values()):
        telefoon["soorten"] = {domein: list(a["soorten"]) for domein, a in register.items()}


def zet_soort(
    stand: dict[str, Any], register: dict[str, Any], dienst: str, domein: str, soort: str, aan: bool
) -> None:
    """Vink één melding aan of uit; ValueError bij een onbekende telefoon of soort."""
    if (telefoon := stand["telefoons"].get(dienst)) is None:
        raise ValueError("Zet deze telefoon eerst aan")
    if soort not in (register.get(domein) or {"soorten": ()})["soorten"]:
        raise ValueError("Deze melding bestaat niet (meer)")
    rest = [s for s in telefoon["soorten"].get(domein, []) if s != soort]
    telefoon["soorten"][domein] = [*rest, soort] if aan else rest


def ontvangers(stand: dict[str, Any], bestaand: Collection[str], domein: str, soort: str) -> list[str]:
    """notify-diensten die deze melding krijgen en nu bestaan."""
    return [
        dienst
        for dienst, telefoon in stand["telefoons"].items()
        if telefoon["aan"] and soort in telefoon["soorten"].get(domein, ()) and dienst in bestaand
    ]
