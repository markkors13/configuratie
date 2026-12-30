"""De actuele prijzen als sensor, voor het energiedashboard en andere integraties."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .beheer import Beheer
from .const import DOMAIN, PRIJSSENSOREN


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(Prijssensor(entry.runtime_data, soort) for soort in PRIJSSENSOREN)


class Prijssensor(SensorEntity):
    _attr_should_poll = False
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 5
    _attr_icon = "mdi:cash"

    def __init__(self, beheer: Beheer, soort: str) -> None:
        self._beheer = beheer
        self._soort = soort
        self.entity_id, self._attr_name, self._attr_native_unit_of_measurement = PRIJSSENSOREN[soort]
        self._attr_unique_id = f"{DOMAIN}_prijs_{soort}"

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._beheer.luister(self._werk_bij))

    @callback
    def _werk_bij(self) -> None:
        self.async_write_ha_state()

    @property
    def available(self) -> bool:
        return self._beheer.prijs(self._soort) is not None

    @property
    def native_value(self) -> float | None:
        prijs = self._beheer.prijs(self._soort)
        return None if prijs is None else round(prijs, 6)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        tarief = self._beheer.geldend(self._soort) or {}
        return {"wijze": tarief.get("wijze"), "vanaf": tarief.get("vanaf")}
