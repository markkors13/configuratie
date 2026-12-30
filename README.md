# Configuratie

Home Assistant-integratie voor instellingen die meerdere eigen integraties
delen: de tarieven van stroom, teruglevering, gas en water, welke telefoon welke
melding krijgt, en de sensoren die ze samen gebruiken. Je stelt ze in het zijbalkpaneel in (alleen voor beheerders).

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

## Meldingen

In het tabblad **Meldingen** staan alle telefoons met de Home Assistant-app en
per integratie haar meldingen. Je vinkt per telefoon aan wat hij krijgt en stuurt
er een testmelding naartoe.

- Een nieuwe telefoon krijgt niets tot je hem aanzet.
- Een nieuwe soort melding gaat aan voor telefoons die al iets van die
  integratie krijgen.
- Een melding die geen enkele telefoon krijgt, verschijnt in Home Assistant.
- Keuzes die eerder in de Laadplanner, Warmtepomp of Woning stonden, worden één
  keer overgenomen.

Wanneer een melding ontstaat, stel je in de integratie zelf in.

## Gedeelde sensoren

In het tabblad **Sensoren** kies je één keer de sensoren die meerdere integraties
gebruiken: netvermogen, vermogen en stroom per fase, hoofdzekering, thuisverbruik,
zonnepanelen, zonverwachting, watermeter en weer.

- Elke integratie houdt haar eigen instelling en werkt dus ook zonder
  Configuratie. Wijzig je een gedeelde sensor, dan past Configuratie hem aan in de
  integraties die de oude gebruikten en herlaadt ze.
- Een integratie met een andere sensor wijkt bewust af en verandert niet. Met
  *Gelijkmaken* laat je haar de gedeelde sensor gebruiken.
- Sensoren van de laadpaal, auto en warmtepomp stel je in bij de Laadplanner en
  Warmtepomp; Woning en Zonnepanelen gaan vanzelf mee.
- De nieuwe sensor moet dezelfde eenheid hebben als de huidige.

De eerste keer neemt Configuratie over wat de meeste integraties gebruiken. Daarbij
verandert er niets in die integraties. Welke instelling bij welke integratie hoort,
staat in `sensoren.py`.

## Prijssensoren

`sensor.totale_stroomprijs`, `sensor.totale_gasprijs`,
`sensor.totale_terugleverprijs` en `sensor.totale_waterprijs`, te kiezen als prijs in
het energiedashboard. Is de prijssensor van een dynamisch tarief niet
beschikbaar, dan is de prijs dat ook niet; er wordt niet met 0 gerekend.

Kosten die Home Assistant al heeft berekend, veranderen niet als je later een
oud tarief aanpast.

## Andere integraties

Integraties lezen `hass.data["configuratie"]`:

```python
{"versie": 1, "tarieven": {"stroom": [...], ...}, "maandbedragen": {...},
 "ontvangers": functie(domein, soort)}
```

De vorm staat in `tarieven.py`. Ontbreekt Configuratie, dan horen ze hun eigen
instelling te gebruiken. [Energie](https://github.com/markkors13/energie) (vanaf
0.6.0) en de [Laadplanner](https://github.com/markkors13/laadplanner) (vanaf
0.9.0) doen dat.

`ontvangers` geeft de notify-diensten voor een melding. Een integratie meldt haar
soorten aan in `hass.data["configuratie_meldingen"]`; de vorm staat in
`meldingen.py`. De Laadplanner (vanaf 0.10.0), de
[Warmtepomp](https://github.com/markkors13/warmtepomp) (vanaf 0.11.0) en
[Woning](https://github.com/markkors13/woning) (vanaf 0.7.0) doen dat.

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

De tests dekken `tarieven.py`, `meldingen.py` en `sensoren.py` en draaien zonder Home Assistant.

## Licentie

[PolyForm Noncommercial 1.0.0](LICENSE): vrij te gebruiken, aan te passen en te delen voor privé- en ander niet-commercieel gebruik. Commercieel gebruik is niet toegestaan.
