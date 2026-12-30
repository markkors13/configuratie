"""Configuratie: instellingen die meerdere eigen integraties delen, op één plek.

Nu de tarieven van stroom, gas en water. Andere integraties lezen ze uit
`hass.data["configuratie"]` (zie tarieven.py voor de vorm) en vallen terug op hun
eigen instelling als Configuratie er niet is.
"""

from __future__ import annotations

import hashlib
import inspect
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .beheer import Beheer
from .const import DOMAIN, PANEEL_COMPONENT, PANEEL_STATISCH, PANEEL_URL, PRIJSSENSOREN

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

PLATFORMS = [Platform.SENSOR]
FRONTEND_MAP = Path(__file__).parent / "frontend"
PANEEL_BESTAND = "configuratie-panel.js"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    websocket_api.async_register_command(hass, ws_data)
    websocket_api.async_register_command(hass, ws_opslaan)
    # Een statisch pad kan maar één keer per HA-run geregistreerd worden.
    await hass.http.async_register_static_paths(
        [StaticPathConfig(PANEEL_STATISCH, str(FRONTEND_MAP), cache_headers=False)]
    )
    return True


def _beheer(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> Beheer | None:
    entries = hass.config_entries.async_loaded_entries(DOMAIN)
    if not entries:
        connection.send_error(msg["id"], "niet_geladen", "Configuratie is niet geladen")
        return None
    return entries[0].runtime_data


def _paneel_data(beheer: Beheer) -> dict[str, Any]:
    return {**beheer.instellingen, "prijzen": {s: beheer.prijs(s) for s in PRIJSSENSOREN}}


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/data"})
@callback
def ws_data(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if (beheer := _beheer(hass, connection, msg)) is not None:
        connection.send_result(msg["id"], _paneel_data(beheer))


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/opslaan", vol.Required("instellingen"): dict}
)
@websocket_api.async_response
async def ws_opslaan(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    if (beheer := _beheer(hass, connection, msg)) is None:
        return
    try:
        await beheer.async_opslaan(msg["instellingen"])
    except ValueError as err:
        connection.send_error(msg["id"], "ongeldig", str(err))
        return
    connection.send_result(msg["id"], _paneel_data(beheer))


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    beheer = Beheer(hass)
    await beheer.async_start()
    entry.runtime_data = beheer
    entry.async_on_unload(beheer.stop)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    versie = (await async_get_integration(hass, DOMAIN)).version
    # Hash van het bestand in de URL: na elke wijziging laden browser en
    # Companion-app het nieuwe paneel, ook zonder ander versienummer.
    inhoud = await hass.async_add_executor_job((FRONTEND_MAP / PANEEL_BESTAND).read_bytes)
    versie = f"{versie}-{hashlib.sha256(inhoud).hexdigest()[:10]}"
    extra = {}
    if "handle_safe_area" in inspect.signature(panel_custom.async_register_panel).parameters:
        extra["handle_safe_area"] = True
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEEL_URL,
        webcomponent_name=PANEEL_COMPONENT,
        sidebar_title="Configuratie",
        sidebar_icon="mdi:home-cog",
        module_url=f"{PANEEL_STATISCH}/{PANEEL_BESTAND}?v={versie}",
        require_admin=True,
        **extra,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    frontend.async_remove_panel(hass, PANEEL_URL, warn_if_unknown=False)
    return True
