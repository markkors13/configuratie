"""Bewaart de gedeelde sensoren en werkt de integraties bij die ze gebruiken."""

from __future__ import annotations

import asyncio
from copy import deepcopy
import logging
from typing import Any

from homeassistant.config_entries import (
    SIGNAL_CONFIG_ENTRY_CHANGED,
    ConfigEntry,
    ConfigEntryChange,
    ConfigEntryState,
)
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store

from .const import OPSLAG_SENSOREN, OPSLAG_VERSIE
from .sensoren import ROLLEN, Instellingen, maak_gelijk, overzicht, past, volg_bronnen, vul_aan, wijzig

_LOGGER = logging.getLogger(__name__)

DOMEINEN = {veld.domein for rol in ROLLEN.values() for veld in rol.velden}
BRONNEN = {rol.bron.domein for rol in ROLLEN.values() if rol.bron}
ZEKERING_A = range(10, 81)


class SensorBeheer:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.waarden: dict[str, Any] = {}
        self._store: Store[dict[str, Any]] = Store(hass, OPSLAG_VERSIE, OPSLAG_SENSOREN)
        self._ontkoppel: list[CALLBACK_TYPE] = []
        # Eén wijziging tegelijk: elke wijziging herlaadt integraties.
        self._slot = asyncio.Lock()

    async def async_start(self) -> None:
        bewaard = await self._store.async_load() or {}
        self.waarden = {k: v for k, v in bewaard.get("waarden", {}).items() if k in ROLLEN}
        # Dan zijn alle integraties geladen en hun instellingen gemigreerd.
        self._ontkoppel.append(async_at_started(self.hass, self._gestart))
        self._ontkoppel.append(
            async_dispatcher_connect(self.hass, SIGNAL_CONFIG_ENTRY_CHANGED, self._entry_gewijzigd)
        )

    @callback
    def stop(self) -> None:
        for ontkoppel in self._ontkoppel:
            ontkoppel()
        self._ontkoppel.clear()

    async def _gestart(self, hass: HomeAssistant) -> None:
        await self.async_ververs()

    @callback
    def _entry_gewijzigd(self, wat: ConfigEntryChange, entry: ConfigEntry) -> None:
        if wat is ConfigEntryChange.UPDATED and entry.domain in BRONNEN and self.hass.is_running:
            self.hass.async_create_task(self.async_ververs())

    def _entries(self) -> dict[str, ConfigEntry]:
        return {
            domein: entries[0]
            for domein in DOMEINEN | BRONNEN
            if (entries := self.hass.config_entries.async_entries(domein, include_ignore=False))
        }

    def _instellingen(self) -> Instellingen:
        return {
            domein: {"data": deepcopy(dict(e.data)), "options": deepcopy(dict(e.options))}
            for domein, e in self._entries().items()
        }

    async def async_ververs(self) -> None:
        """Rollen aanvullen en wijzigingen in Warmtepomp en Laadplanner doorgeven."""
        async with self._slot:
            instellingen = self._instellingen()
            nieuw = dict(self.waarden)
            aangevuld = vul_aan(nieuw, instellingen)
            gewijzigd, geraakt = volg_bronnen(nieuw, instellingen)
            if aangevuld or gewijzigd:
                await self._async_toepassen(nieuw, instellingen, geraakt)

    async def async_zet(self, rol_id: str, waarde: Any) -> list[str]:
        """Kies een gedeelde sensor; geeft de integraties terug die niet herladen konden."""
        async with self._slot:
            self._controleer(rol_id, waarde)
            instellingen = self._instellingen()
            nieuw = dict(self.waarden)
            return await self._async_toepassen(
                nieuw, instellingen, wijzig(nieuw, instellingen, rol_id, waarde)
            )

    async def async_gelijk(self, rol_id: str, domein: str) -> list[str]:
        async with self._slot:
            instellingen = self._instellingen()
            geraakt = maak_gelijk(self.waarden, instellingen, rol_id, domein)
            return await self._async_toepassen(self.waarden, instellingen, geraakt)

    def _controleer(self, rol_id: str, waarde: Any) -> None:
        if (rol := ROLLEN.get(rol_id)) is None or rol.bron is not None:
            raise ValueError("Deze sensor is hier niet in te stellen")
        if rol.soort == "ampere":
            if type(waarde) is not int or waarde not in ZEKERING_A:
                raise ValueError("Vul een hele waarde in van 10 tot en met 80 A")
            return
        if not isinstance(waarde, str) or (state := self.hass.states.get(waarde)) is None:
            raise ValueError("Deze sensor bestaat niet in Home Assistant")
        nu = self.hass.states.get(self.waarden.get(rol_id) or "")
        eenheid = state.attributes.get("unit_of_measurement")
        if not past(rol.soort, waarde, eenheid, nu and nu.attributes.get("unit_of_measurement")):
            raise ValueError("Deze sensor heeft niet de juiste eenheid")

    async def _async_toepassen(
        self, waarden: dict[str, Any], instellingen: Instellingen, domeinen: set[str]
    ) -> list[str]:
        self.waarden = waarden
        await self._store.async_save({"waarden": waarden})
        entries = self._entries()
        mislukt = []
        for domein in sorted(domeinen):
            entry = entries[domein]
            self.hass.config_entries.async_update_entry(entry, **instellingen[domein])
            if entry.disabled_by or entry.state is ConfigEntryState.NOT_LOADED:
                continue
            _LOGGER.info("Gedeelde sensor gewijzigd; %s wordt herladen", domein)
            try:
                gelukt = await self.hass.config_entries.async_reload(entry.entry_id)
            except HomeAssistantError as err:
                _LOGGER.warning("%s herladen mislukt: %s", domein, err)
                gelukt = False
            if not gelukt:
                mislukt.append(domein)
        return mislukt

    async def async_paneel(self) -> dict[str, Any]:
        await self.async_ververs()
        entries = self._entries()
        return {
            "rollen": overzicht(self.waarden, self._instellingen()),
            "integraties": {domein: entry.title for domein, entry in entries.items()},
        }
