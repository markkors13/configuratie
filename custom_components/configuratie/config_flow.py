"""Config flow: alleen toevoegen; de tarieven zelf vul je in het paneel in."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers import entity_registry as er

from .const import DOMAIN, PRIJSSENSOREN


class ConfiguratieConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    def _bezet(self) -> list[str]:
        """Entity-id's die een andere integratie of helper al gebruikt."""
        register = er.async_get(self.hass)
        return [
            entity_id
            for entity_id, _, _ in PRIJSSENSOREN.values()
            if ((entry := register.async_get(entity_id)) is not None and entry.platform != DOMAIN)
            or (entry is None and self.hass.states.get(entity_id) is not None)
        ]

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        fouten: dict[str, str] = {}
        bezet = self._bezet()
        if user_input is not None:
            # Anders krijgen onze sensoren een naam met _2 en blijft de rest van
            # Home Assistant de oude prijzen gebruiken.
            if not bezet:
                return self.async_create_entry(title="Configuratie", data={})
            fouten["base"] = "sensoren_bezet"
        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema({}),
            errors=fouten,
            description_placeholders={"bezet": ", ".join(bezet) or "–"},
        )
