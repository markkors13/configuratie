# Configuratie

Home Assistant-integratie voor instellingen die meerdere eigen integraties
delen. Nu zijn dat de tarieven van stroom, teruglevering, gas en water. Je vult ze
in het zijbalkpaneel in (alleen voor beheerders).

## Tarieven

Elk tarief heeft een ingangsdatum en gaat op die dag vanzelf in; een nieuw tarief
kun je dus vooraf invullen. Het oudste tarief geldt ook voor de tijd ervoor.
Bedragen zijn inclusief btw.

| Soort | Mogelijkheden |
|---|---|
| Stroom, gas | Vast (prijs), of dynamisch (prijssensor + opslag + belasting); vaste kosten per jaar |
| Teruglevering | Vaste vergoeding min terugleverkosten, of salderen (zelfde prijs als stroom) |
| Water | Prijs per m³ en vastrecht per jaar |

Vaste kosten mogen negatief zijn (vermindering energiebelasting). Leeg betekent
"niet bekend", niet nul. Daarnaast is er een maandbedrag voor stroom en gas samen
en voor water, eventueel met een ingangsdatum.

## Sensoren

`sensor.totale_stroomprijs`, `sensor.totale_gasprijs`,
`sensor.totale_terugleverprijs` en `sensor.totale_waterprijs`, te kiezen als prijs in
het energiedashboard. Is de prijssensor van een dynamisch tarief niet
beschikbaar, dan is de prijs dat ook niet; er wordt niet met 0 gerekend.

Kosten die Home Assistant al heeft berekend, veranderen niet als je later een
oud tarief aanpast.

## Andere integraties

Integraties lezen `hass.data["configuratie"]`:

```python
{"versie": 1, "tarieven": {"stroom": [...], ...}, "maandbedragen": {...}}
```

De vorm staat in `tarieven.py`. Ontbreekt Configuratie, dan horen ze hun eigen
instelling te gebruiken. [Energie](https://github.com/markkors13/energie) (vanaf
0.6.0) en de [Laadplanner](https://github.com/markkors13/laadplanner) (vanaf
0.9.0) doen dat.

## Installeren

Via de Marketplace (HACS): voeg `https://github.com/markkors13/configuratie` toe als
custom repository met type *Integration*, download Configuratie, herstart Home
Assistant en voeg de integratie toe. Bestaan er al sensoren met de namen
hierboven, bijvoorbeeld van een template-helper, verwijder die dan eerst. De
historie blijft staan en loopt door in de nieuwe sensor.

## Testen

```
pip install -r requirements_test.txt
pytest
```

De tests dekken `tarieven.py` en draaien zonder Home Assistant.

## Licentie

[PolyForm Noncommercial 1.0.0](LICENSE): vrij te gebruiken, aan te passen en te delen voor privé- en ander niet-commercieel gebruik. Commercieel gebruik is niet toegestaan.
