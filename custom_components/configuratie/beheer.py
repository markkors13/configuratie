"""Bewaart de tarieven en stelt ze, met de meldingen, beschikbaar aan de sensoren en andere integraties."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
import math
from typing import Any

from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN, GEGEVENS_VERSIE, OPSLAG_VERSIE
from .meldingbeheer import MeldingBeheer
from .sensorbeheer import SensorBeheer
from .tarieven import bronnen, controleer, geldend, leeg, prijs


class Beheer:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.instellingen: dict[str, Any] = leeg()
        self.meldingen = MeldingBeheer(hass)
        self.sensoren = SensorBeheer(hass)
        self._store: Store[dict[str, Any]] = Store(hass, OPSLAG_VERSIE, DOMAIN)
        self._luisteraars: list[Callable[[], None]] = []
        self._stop_bronnen: CALLBACK_TYPE | None = None
        self._stop_dag: CALLBACK_TYPE | None = None

    async def async_start(self) -> None:
        if (bewaard := await self._store.async_load()) is not None:
            # Een onleesbaar bestand niet stil vervangen door lege tarieven: dan
            # mislukt het laden en vallen andere integraties terug op zichzelf.
            self.instellingen = controleer(bewaard)
        await self.meldingen.async_start()
        await self.sensoren.async_start()
        self._deel()
        self._volg_bronnen()
        # Om middernacht kan een volgend tarief ingaan.
        self._stop_dag = async_track_time_change(
            self.hass, self._dag_voorbij, hour=0, minute=0, second=0
        )

    async def async_stop(self) -> None:
        for stop in (self._stop_bronnen, self._stop_dag):
            if stop is not None:
                stop()
        self._stop_bronnen = self._stop_dag = None
        self.hass.data.pop(DOMAIN, None)
        self.sensoren.stop()
        await self.meldingen.async_stop()

    async def async_opslaan(self, ruw: dict[str, Any]) -> None:
        """Controleer en bewaar; ValueError laat alles zoals het was."""
        nieuw = controleer(ruw)
        await self._store.async_save(nieuw)
        self.instellingen = nieuw
        self._deel()
        self._volg_bronnen()
        self._meld()

    @callback
    def luister(self, functie: Callable[[], None]) -> CALLBACK_TYPE:
        self._luisteraars.append(functie)
        return lambda: self._luisteraars.remove(functie)

    def prijs(self, soort: str) -> float | None:
        return prijs(self.instellingen["tarieven"], soort, dt_util.now().date(), self._lees)

    def geldend(self, soort: str) -> dict[str, Any] | None:
        return geldend(self.instellingen["tarieven"][soort], dt_util.now().date())

    def _lees(self, entity_id: str) -> float | None:
        if (state := self.hass.states.get(entity_id)) is None:
            return None
        try:
            waarde = float(state.state)
        except ValueError:
            return None
        return waarde if math.isfinite(waarde) else None

    def _deel(self) -> None:
        self.hass.data[DOMAIN] = {
            "versie": GEGEVENS_VERSIE,
            **self.instellingen,
            "ontvangers": self.meldingen.ontvangers,
        }

    def _volg_bronnen(self) -> None:
        if self._stop_bronnen is not None:
            self._stop_bronnen()
            self._stop_bronnen = None
        if ids := bronnen(self.instellingen["tarieven"]):
            self._stop_bronnen = async_track_state_change_event(
                self.hass, sorted(ids), self._bron_gewijzigd
            )

    @callback
    def _bron_gewijzigd(self, event: Event[Any]) -> None:
        self._meld()

    @callback
    def _dag_voorbij(self, nu: datetime) -> None:
        self._meld()

    @callback
    def _meld(self) -> None:
        for functie in list(self._luisteraars):
            functie()
