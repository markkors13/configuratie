"""Bewaart de meldingskeuzes, zoekt de telefoons en stuurt een testmelding."""

from __future__ import annotations

from typing import Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import slugify

from .const import MELDINGEN_REGISTER, OPSLAG_MELDINGEN, OPSLAG_VERSIE, PANEEL_URL
from .meldingen import leeg, lees, neem_over, ontvangers, zet_soort, zet_telefoon

# notify-diensten die niet naar één apparaat gaan.
ALGEMEEN = {"notify", "send_message", "persistent_notification"}
VOORVOEGSEL = "notify.mobile_app_"
BEWAAR_NA_S = 1


class MeldingBeheer:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.stand: dict[str, Any] = leeg()
        # Los van de tarieven: een fout in het ene bestand raakt het andere niet.
        self._store: Store[dict[str, Any]] = Store(hass, OPSLAG_VERSIE, OPSLAG_MELDINGEN)
        self._stop_start: CALLBACK_TYPE | None = None

    async def async_start(self) -> None:
        self.stand = lees(await self._store.async_load())
        # Dan zijn alle integraties geladen en hebben ze zich aangemeld.
        self._stop_start = async_at_started(self.hass, self._gestart)

    async def async_stop(self) -> None:
        if self._stop_start is not None:
            self._stop_start()
            self._stop_start = None
        await self._store.async_save(self.stand)

    @callback
    def _gestart(self, hass: HomeAssistant) -> None:
        self._register()

    def _register(self) -> dict[str, Any]:
        """Aangemelde integraties; nieuwe worden meteen verwerkt en bewaard."""
        register = self.hass.data.get(MELDINGEN_REGISTER, {})
        if neem_over(self.stand, register):
            self._store.async_delay_save(lambda: self.stand, BEWAAR_NA_S)
        return register

    def _diensten(self) -> set[str]:
        return {
            f"notify.{naam}"
            for naam in self.hass.services.async_services_for_domain("notify")
            if naam not in ALGEMEEN
        }

    @callback
    def ontvangers(self, domein: str, soort: str) -> list[str]:
        """Voor andere integraties: naar welke notify-diensten deze melding gaat."""
        self._register()
        return ontvangers(self.stand, self._diensten(), domein, soort)

    async def async_zet_telefoon(self, dienst: str, aan: bool) -> None:
        zet_telefoon(self.stand, self._register(), dienst, aan)
        await self._store.async_save(self.stand)

    async def async_zet_soort(self, dienst: str, domein: str, soort: str, aan: bool) -> None:
        zet_soort(self.stand, self._register(), dienst, domein, soort, aan)
        await self._store.async_save(self.stand)

    async def async_test(self, dienst: str) -> None:
        if dienst not in self._diensten():
            raise ValueError("Deze telefoon is nu niet bereikbaar via Home Assistant")
        await self.hass.services.async_call(
            "notify",
            dienst.removeprefix("notify."),
            {
                "title": "Testmelding",
                "message": "Meldingen van Home Assistant komen aan op deze telefoon.",
                "data": {
                    "tag": "configuratie_test",
                    "url": f"/{PANEEL_URL}#meldingen",
                    "clickAction": f"/{PANEEL_URL}#meldingen",
                },
            },
            blocking=True,
        )

    async def async_paneel(self) -> dict[str, Any]:
        register = self._register()
        diensten = self._diensten()
        apps = {
            f"{VOORVOEGSEL}{slugify(naam)}": entry
            for entry in self.hass.config_entries.async_entries("mobile_app")
            if (naam := entry.data.get("device_name"))
        }
        gekozen = self.stand["telefoons"]
        bekend = {d for d in diensten if d.startswith(VOORVOEGSEL)} | set(apps)
        # Een telefoon die weg is, blijft in beeld zolang hij aan staat.
        bekend |= {d for d, item in gekozen.items() if d in diensten or item["aan"]}
        telefoons = []
        for dienst in bekend:
            entry = apps.get(dienst)
            naam = entry.data["device_name"] if entry else None
            gebruiker = None
            if entry and (user_id := entry.data.get("user_id")):
                if (user := await self.hass.auth.async_get_user(user_id)) is not None:
                    gebruiker = user.name
            item = gekozen.get(dienst, {"aan": False, "soorten": {}})
            telefoons.append(
                {
                    "dienst": dienst,
                    "naam": naam or dienst.removeprefix(VOORVOEGSEL).removeprefix("notify.").replace("_", " "),
                    "gebruiker": gebruiker,
                    "bereikbaar": dienst in diensten,
                    **item,
                }
            )
        telefoons.sort(key=lambda t: (t["naam"].lower(), t["dienst"]))
        return {
            "telefoons": telefoons,
            "integraties": [
                {
                    "domein": domein,
                    "naam": a["naam"],
                    "soorten": [{"id": soort, **tekst} for soort, tekst in a["soorten"].items()],
                }
                for domein, a in sorted(register.items(), key=lambda paar: paar[1]["naam"])
            ],
        }
