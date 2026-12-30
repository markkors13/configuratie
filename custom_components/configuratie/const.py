"""Constanten voor Configuratie."""

from __future__ import annotations

DOMAIN = "configuratie"

OPSLAG_VERSIE = 1
OPSLAG_MELDINGEN = f"{DOMAIN}.meldingen"
OPSLAG_SENSOREN = f"{DOMAIN}.sensoren"

# Hier melden andere integraties hun meldingen aan (zie meldingen.py). Los van
# DOMAIN, zodat de volgorde van laden niet uitmaakt.
MELDINGEN_REGISTER = "configuratie_meldingen"

# Vorm van wat andere integraties in `hass.data["configuratie"]` lezen. Alleen
# ophogen als een bestaand veld verandert; nieuwe velden mogen er zo bij.
GEGEVENS_VERSIE = 1

# soort -> (entity_id, naam, eenheid). De eerste twee namen bestonden al als
# template-helper; met dezelfde entity_id loopt de historie door.
PRIJSSENSOREN: dict[str, tuple[str, str, str]] = {
    "stroom": ("sensor.totale_stroomprijs", "Totale stroomprijs", "EUR/kWh"),
    "gas": ("sensor.totale_gasprijs", "Totale gasprijs", "EUR/m³"),
    "teruglevering": ("sensor.totale_terugleverprijs", "Totale terugleverprijs", "EUR/kWh"),
    "water": ("sensor.totale_waterprijs", "Totale waterprijs", "EUR/m³"),
}

# Paneel.
PANEEL_URL = "configuratie"
PANEEL_COMPONENT = "configuratie-panel"
PANEEL_STATISCH = "/configuratie_static"
