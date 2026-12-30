/*
 * Configuratie – zijbalkpaneel voor Home Assistant.
 *
 * Eén bestand zonder build-stap of externe bibliotheken, in dezelfde stijl als
 * de Laadplanner, Energie, Warmtepomp, Zonnepanelen en Woning.
 *
 * Hier staan de tarieven die de andere integraties gebruiken, welke telefoon
 * welke melding krijgt en welke sensoren ze delen. Alleen voor beheerders. Elke wijziging wordt meteen
 * opgeslagen.
 */

const esc = (tekst) =>
  String(tekst ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const foutTekst = (err) =>
  err?.message || err?.error?.message || (typeof err === "object" ? JSON.stringify(err) : String(err));

const bedrag = (waarde, min = 2, max = min) => {
  if (waarde === null || waarde === undefined) return "–";
  const tekst = Math.abs(waarde).toLocaleString("nl-NL", { minimumFractionDigits: min, maximumFractionDigits: max });
  return `${waarde < 0 ? "−" : ""}€ ${tekst}`;
};
const prijs = (waarde) => bedrag(waarde, 2, 5);
// Voor een invoerveld: komma als decimaalteken, geen duizendtallen.
const invoer = (waarde) => (waarde === null || waarde === undefined ? "" : String(waarde).replace(".", ","));

// "1.234,56", "0,25", "0.25" en "− 12,50"; leeg is null, onleesbaar NaN.
export const leesGetal = (tekst) => {
  let t = String(tekst ?? "").replace(/[€\s]/g, "").replace(/[−–]/g, "-");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
};

const opsomming = (namen) =>
  namen.length < 2 ? namen.join("") : `${namen.slice(0, -1).join(", ")} en ${namen.at(-1)}`;

const datum = (iso) => {
  const [j, m, d] = iso.split("-").map(Number);
  return new Date(j, m - 1, d).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });
};
const vandaag = () => {
  const nu = new Date();
  return `${nu.getFullYear()}-${String(nu.getMonth() + 1).padStart(2, "0")}-${String(nu.getDate()).padStart(2, "0")}`;
};

const SOORTEN = {
  stroom: { naam: "Stroom", eenheid: "kWh", kleur: "--tb-stroom", dynamisch: true },
  teruglevering: { naam: "Teruglevering", eenheid: "kWh", kleur: "--tb-terug" },
  gas: { naam: "Gas", eenheid: "m³", kleur: "--tb-gas", dynamisch: true },
  water: { naam: "Water", eenheid: "m³", kleur: "--tb-water" },
};
const TABS = [
  ["tarieven", "Tarieven"],
  ["meldingen", "Meldingen"],
  ["sensoren", "Sensoren"],
];
const SENSORGROEPEN = {
  net: ["Net en huis"],
  zon: ["Zonnepanelen"],
  verwachting: ["Zonverwachting per dag"],
  water: ["Water"],
  weer: ["Weer"],
  laadplanner: ["Van de Laadplanner", "Stel je in bij de opties van de Laadplanner. De andere integraties gaan vanzelf mee."],
  warmtepomp: ["Van de Warmtepomp", "Stel je in bij de opties van de Warmtepomp. De andere integraties gaan vanzelf mee."],
};
const EENHEDEN = { vermogen: ["W", "kW"], stroom: ["A"], energie: ["Wh", "kWh", "MWh"], water: ["m³", "L"], doorstroming: ["L/min", "L/h", "m³/h"] };
const CONTRACTEN = { energie: "Stroom en gas samen", water: "Water" };

class ConfiguratiePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._data = null;
    // Open formulier: {soort, index (null = nieuw), waarden, fout, wissen}.
    this._form = null;
    this._bezig = false;
    this._tab = "tarieven";
    // Tabblad Meldingen: telefoons, soorten en per telefoon de uitkomst van de test.
    this._meldingen = null;
    this._tests = {};
    // Aantal wijzigingen dat nog onderweg is.
    this._onderweg = 0;
    // Tabblad Sensoren; open keuze: {rol, waarde, fout}.
    this._sensoren = null;
    this._sensorForm = null;
    this._sensorBezig = false;
  }

  set hass(hass) {
    const eerste = !this._hass;
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (eerste) {
      this._bouw();
      this._laad();
      this._laadTab();
      return;
    }
    // Een prijs is veranderd: opnieuw ophalen, maar niet onder het typen.
    const sleutel = this._prijsSleutel();
    if (sleutel !== this._sleutel && !this._form) {
      this._sleutel = sleutel;
      this._laad();
    }
  }

  get hass() {
    return this._hass;
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) {
      this._menu.narrow = narrow;
      this._menu.style.display = narrow ? "" : "none";
    }
  }

  set panel(panel) {
    this._panel = panel;
  }

  connectedCallback() {
    this._tabUitAdres();
    if (!this._hass || !this._main) return;
    if (this._form) this._leesFormulier();
    else this._laad();
    this._render();
    this._laadTab();
  }

  // Andere panelen verwijzen naar /configuratie#meldingen.
  _tabUitAdres() {
    const gevraagd = location.hash.replace("#", "");
    this._tab = TABS.some(([id]) => id === gevraagd) ? gevraagd : "tarieven";
  }

  _prijsSleutel() {
    return ["stroomprijs", "gasprijs", "terugleverprijs", "waterprijs"]
      .map((naam) => this._hass.states[`sensor.totale_${naam}`]?.state)
      .join("|");
  }

  _bouw() {
    const root = this.shadowRoot;
    root.innerHTML = `<style>${CSS}</style>
      <div class="kop"><span class="menu"></span><div class="titel">Configuratie</div></div>
      <nav class="tabs" role="tablist"></nav>
      <div class="scroll"><main></main></div>`;
    this._main = root.querySelector("main");
    this._tabs = root.querySelector(".tabs");
    this._tabUitAdres();
    if (customElements.get("ha-menu-button")) {
      this._menu = document.createElement("ha-menu-button");
      this._menu.hass = this._hass;
      this._menu.narrow = this._narrow;
      this._menu.style.display = this._narrow ? "" : "none";
      root.querySelector(".menu").appendChild(this._menu);
    }
    root.addEventListener("click", (ev) => this._klik(ev));
    root.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (this._tab === "sensoren") return void this._bewaarSensor();
      this._bewaarFormulier();
    });
    root.addEventListener("change", (ev) => {
      if (ev.target.name === "sensor") this._sensorForm.waarde = ev.target.value;
      if (ev.target.name !== "wijze") return;
      this._leesFormulier();
      this._render();
      this._main.querySelector("[name=wijze]")?.focus();
    });
    // Zonder luisteraar op touchstart toont Safari (iOS) geen :active.
    root.addEventListener("touchstart", () => {}, { passive: true });
    this._sleutel = this._prijsSleutel();
    this._render();
  }

  async _laad() {
    try {
      const data = await this._hass.callWS({ type: "configuratie/data" });
      if (this._form) return;
      this._data = data;
      this._fout = null;
    } catch (err) {
      this._fout = foutTekst(err);
    }
    this._render();
  }

  // Bewaar het geheel; bij een fout blijft het formulier open met de melding.
  async _opslaan(wijzig) {
    if (this._bezig) return;
    const nieuw = structuredClone({ tarieven: this._data.tarieven, maandbedragen: this._data.maandbedragen });
    wijzig(nieuw);
    this._bezig = true;
    this._form.fout = null;
    this._render();
    try {
      this._data = await this._hass.callWS({ type: "configuratie/opslaan", instellingen: nieuw });
      this._form = null;
    } catch (err) {
      this._form.fout = foutTekst(err);
    }
    this._bezig = false;
    this._render();
  }

  _klik(ev) {
    const doel = ev.target.closest("[data-actie]");
    if (!doel || doel.disabled) return;
    const { actie, soort, index } = doel.dataset;
    if (actie === "tab") return void this._naarTab(doel.dataset.waarde);
    if (actie.startsWith("sensor")) return void this._sensorKlik(actie, doel.dataset);
    if (actie.startsWith("melding")) return void this._meldingKlik(actie, doel.dataset);
    if (actie === "opnieuw") return void this._laad();
    if (actie === "annuleer") {
      this._form = null;
      this._laad();
    } else if (actie === "nieuw") {
      this._form = { soort, index: null, waarden: this._voorstel(soort) };
    } else if (actie === "wijzig") {
      this._form = { soort, index: Number(index), waarden: this._naarInvoer(this._data.tarieven[soort][index]) };
    } else if (actie === "maandbedragen") {
      const m = this._data.maandbedragen;
      this._form = { soort: "maandbedragen", waarden: {} };
      for (const id of Object.keys(CONTRACTEN)) {
        this._form.waarden[`${id}_bedrag`] = invoer(m[id]?.bedrag);
        this._form.waarden[`${id}_vanaf`] = m[id]?.vanaf || "";
      }
    } else if (actie === "wis") {
      this._leesFormulier();
      this._form.wissen = true;
    } else if (actie === "wis-niet") {
      this._form.wissen = false;
    } else if (actie === "wis-zeker") {
      const f = this._form;
      return void this._opslaan((n) => n.tarieven[f.soort].splice(f.index, 1));
    } else return;
    this._render();
    this._main.querySelector("form input, form select")?.focus({ preventScroll: true });
  }

  _naarTab(tab) {
    // Wat in een open formulier getypt is, blijft staan.
    if (this._form) this._leesFormulier();
    this._tab = tab;
    history.replaceState(history.state, "", `#${tab}`);
    this._laadTab();
    this._render();
    this.shadowRoot.querySelector(".scroll").scrollTop = 0;
    this._tabs.querySelector(".actief").focus({ preventScroll: true });
  }

  _laadTab() {
    if (this._tab === "meldingen") this._laadMeldingen();
    if (this._tab === "sensoren") this._laadSensoren();
  }

  // -- sensoren ---------------------------------------------------------------

  async _laadSensoren() {
    try {
      this._sensoren = await this._hass.callWS({ type: "configuratie/sensoren" });
      this._sensorFout = null;
    } catch (err) {
      this._sensorFout = foutTekst(err);
    }
    this._render();
  }

  _sensorKlik(actie, { rol, domein }) {
    if (actie === "sensoren-opnieuw") return this._laadSensoren();
    if (this._sensorBezig) return;
    if (actie === "sensor-gelijk") {
      return this._stuurSensor({ type: "configuratie/sensor_gelijk", rol, domein });
    }
    this._sensorForm = actie === "sensor-wijzig"
      ? { rol, waarde: String(this._sensoren.rollen.find((r) => r.id === rol).waarde ?? "") }
      : null;
    this._sensorBericht = null;
    this._render();
    this._main.querySelector("[name=sensor]")?.focus({ preventScroll: true });
  }

  _bewaarSensor() {
    if (this._sensorBezig) return;
    const f = this._sensorForm;
    const rol = this._sensoren.rollen.find((r) => r.id === f.rol);
    f.waarde = this._main.querySelector("[name=sensor]").value;
    const waarde = rol.soort === "ampere" ? Number(f.waarde) : f.waarde;
    if (!waarde || (rol.soort === "ampere" && !Number.isInteger(waarde))) {
      f.fout = rol.soort === "ampere" ? "Vul een heel getal in" : "Kies een sensor";
      return this._render();
    }
    return this._stuurSensor({ type: "configuratie/sensor_zetten", rol: f.rol, waarde });
  }

  async _stuurSensor(bericht) {
    this._sensorBezig = true;
    this._sensorBericht = null;
    if (this._sensorForm) this._sensorForm.fout = null;
    this._render();
    try {
      const antwoord = await this._hass.callWS(bericht);
      this._sensoren = antwoord;
      this._sensorForm = null;
      this._sensorFout = null;
      const mislukt = antwoord.herladen_mislukt.map((d) => this._integratie(d));
      this._sensorBericht = mislukt.length
        ? { fout: true, tekst: `Opgeslagen, maar herladen mislukte voor ${opsomming(mislukt)}. Kijk bij Apparaten en diensten.` }
        : { tekst: "Opgeslagen." };
    } catch (err) {
      if (this._sensorForm) this._sensorForm.fout = foutTekst(err);
      else this._sensorBericht = { fout: true, tekst: `Niet gelukt: ${foutTekst(err)}` };
    }
    this._sensorBezig = false;
    this._render();
  }

  _integratie(domein) {
    return this._sensoren.integraties[domein] || domein;
  }

  // Entiteiten die passen: zelfde eenheid als de huidige sensor.
  _sensorKeuzes(rol) {
    const eenheid = (id) => this._hass.states[id]?.attributes.unit_of_measurement;
    const goed = EENHEDEN[rol.soort] || [];
    const nu = goed.includes(eenheid(rol.waarde)) ? [eenheid(rol.waarde)] : goed;
    const lijst = Object.values(this._hass.states)
      .filter((s) => (rol.soort === "weer" ? s.entity_id.startsWith("weather.") : s.entity_id.startsWith("sensor.") && nu.includes(s.attributes.unit_of_measurement)))
      .map((s) => [s.entity_id, s.attributes.friendly_name || s.entity_id])
      .sort((a, b) => a[1].localeCompare(b[1], "nl"));
    if (rol.waarde && !lijst.some(([id]) => id === rol.waarde)) lijst.unshift([rol.waarde, `${rol.waarde} (niet gevonden)`]);
    // Twee sensoren met dezelfde naam zijn alleen aan hun id te onderscheiden.
    const aantal = {};
    for (const [, naam] of lijst) aantal[naam] = (aantal[naam] || 0) + 1;
    return lijst.map(([id, naam]) => [id, aantal[naam] > 1 ? `${naam} (${id})` : naam]);
  }

  _sensorenTab() {
    const fout = this._sensorFout
      ? `<section class="kaart waarschuwing" role="alert">Sensoren laden mislukt: ${esc(this._sensorFout)} <button class="link" data-actie="sensoren-opnieuw">Opnieuw</button></section>`
      : "";
    const d = this._sensoren;
    if (!d) return fout || '<section class="kaart">Laden…</section>';
    const b = this._sensorBericht;
    return `${fout}
      ${b ? `<section class="kaart vast ${b.fout ? "waarschuwing" : ""}" role="${b.fout ? "alert" : "status"}">${esc(b.tekst)}</section>` : ""}
      <section class="kaart"><p class="sub kaal">Een sensor die meerdere integraties gebruiken, kies je hier één keer. Wijzig je hem, dan krijgen de integraties die hem gebruiken de nieuwe sensor en worden ze kort herladen. Wijkt een integratie af, dan blijft haar eigen keuze staan.</p></section>
      ${Object.entries(SENSORGROEPEN).map(([groep, [naam, uitleg]]) => {
        const rollen = d.rollen.filter((r) => r.groep === groep);
        return rollen.length ? `<section class="kaart"><h2>${naam}</h2>${uitleg ? `<p class="sub">${uitleg}</p>` : ""}${rollen.map((r) => this._sensorRij(r)).join("")}</section>` : "";
      }).join("")}`;
  }

  _sensorRij(r) {
    const volgers = r.gebruikers.filter((g) => g.volgt).map((g) => this._integratie(g.domein));
    if (this._sensorForm?.rol === r.id) return `<div class="tarief open">${this._sensorFormulier(r, volgers)}</div>`;
    const s = this._hass.states[r.waarde];
    const wat = r.soort === "ampere"
      ? [`${esc(r.waarde)} A`, ""]
      : r.waarde ? [esc(s?.attributes.friendly_name || r.waarde), s ? esc(r.waarde) : "niet gevonden in Home Assistant"] : ["niet ingesteld", ""];
    const uit = this._sensorForm || this._sensorBezig ? "disabled" : "";
    const anders = r.gebruikers.filter((g) => !g.volgt).map((g) => {
      const naam = esc(this._integratie(g.domein));
      const eigen = g.eigen === null ? "gebruikt deze sensor niet" : `gebruikt ${esc(g.eigen)}${r.soort === "ampere" ? " A" : ""}`;
      return `<div class="afwijking"><span class="sub">${naam} ${eigen}</span>
        <button class="link" data-actie="sensor-gelijk" data-rol="${r.id}" data-domein="${esc(g.domein)}" aria-label="${esc(r.naam)}: ${naam} gelijkmaken" ${uit}>Gelijkmaken</button></div>`;
    }).join("");
    return `<div class="tarief">
      <div class="wanneer"><span>${esc(r.naam)}</span></div>
      <div class="wat"><div>${wat[0]}</div>${wat[1] ? `<div class="sub">${wat[1]}</div>` : ""}
        ${volgers.length ? `<div class="sub">${r.bron ? "Ook in" : "Voor"} ${esc(opsomming(volgers))}</div>` : ""}</div>
      ${r.bron ? "<span></span>" : `<button class="link" data-actie="sensor-wijzig" data-rol="${r.id}" aria-label="${esc(r.naam)} wijzigen" ${uit}>Wijzigen</button>`}
      ${anders}</div>`;
  }

  _sensorFormulier(r, volgers) {
    const f = this._sensorForm;
    const uit = this._sensorBezig ? "disabled" : "";
    const veld = r.soort === "ampere"
      ? `<input name="sensor" type="number" min="10" max="80" step="1" inputmode="numeric" value="${esc(f.waarde)}" ${uit}>`
      : `<select name="sensor" ${uit}><option value="">Kies een sensor</option>${this._sensorKeuzes(r).map(([id, naam]) => `<option value="${esc(id)}" ${id === f.waarde ? "selected" : ""}>${esc(naam)}</option>`).join("")}</select>`;
    return `<form novalidate>
      <label class="veld"><span>${esc(r.naam)}${r.soort === "ampere" ? " (A)" : ""}</span>${veld}
        <small>${volgers.length ? `Wordt aangepast in en herlaadt: ${esc(opsomming(volgers))}.` : "Geen integratie gebruikt deze nu."}</small></label>
      ${f.fout ? `<p class="fout" role="alert">${esc(f.fout)}</p>` : ""}
      <div class="knoppen"><button class="knop" ${uit}>${this._sensorBezig ? "Bezig…" : "Opslaan"}</button>
        <button type="button" class="knop licht" data-actie="sensor-annuleer" ${uit}>Annuleren</button></div></form>`;
  }

  // -- meldingen --------------------------------------------------------------

  async _laadMeldingen() {
    try {
      this._meldingen = await this._hass.callWS({ type: "configuratie/meldingen" });
      this._meldingFout = null;
    } catch (err) {
      this._meldingFout = foutTekst(err);
    }
    this._render();
  }

  async _meldingKlik(actie, { dienst, domein, soort, aan }) {
    if (actie === "meldingen-opnieuw") return this._laadMeldingen();
    if (actie === "melding-test") {
      this._tests[dienst] = { tekst: "Versturen…", bezig: true };
      this._render();
      try {
        await this._hass.callWS({ type: "configuratie/melding_test", dienst });
        this._tests[dienst] = { tekst: "Testmelding verstuurd" };
      } catch (err) {
        this._tests[dienst] = { tekst: `Versturen mislukt: ${foutTekst(err)}`, fout: true };
      }
      return this._render();
    }
    // Het vinkje verandert meteen. Bij snel achter elkaar klikken telt pas het
    // antwoord op de laatste wijziging, anders springen vinkjes even terug.
    this._onderweg += 1;
    const nieuw = aan !== "true";
    const telefoon = this._meldingen.telefoons.find((t) => t.dienst === dienst);
    if (actie === "melding-telefoon") telefoon.aan = nieuw;
    else {
      const rest = (telefoon.soorten[domein] || []).filter((s) => s !== soort);
      telefoon.soorten[domein] = nieuw ? [...rest, soort] : rest;
    }
    this._render();
    let antwoord = null;
    try {
      antwoord = await this._hass.callWS(
        actie === "melding-telefoon"
          ? { type: "configuratie/melding_telefoon", dienst, aan: nieuw }
          : { type: "configuratie/melding_soort", dienst, domein, soort, aan: nieuw },
      );
    } catch (err) {
      this._wijzigFout = foutTekst(err);
    }
    this._onderweg -= 1;
    if (this._onderweg) return;
    const fout = this._wijzigFout;
    this._wijzigFout = null;
    // Niet bewaard: weer tonen wat er echt staat.
    if (fout) await this._laadMeldingen();
    else this._meldingen = antwoord;
    this._meldingFout = fout || null;
    this._render();
  }

  _meldingenTab() {
    const fout = this._meldingFout
      ? `<section class="kaart waarschuwing vast" role="alert">Niet gelukt: ${esc(this._meldingFout)} <button class="link" data-actie="meldingen-opnieuw">Opnieuw</button></section>`
      : "";
    const m = this._meldingen;
    if (!m) return fout || '<section class="kaart">Laden…</section>';
    const actief = m.telefoons.filter((t) => t.aan);
    return `${fout}
      <section class="kaart"><h2>Telefoons</h2>
        ${m.telefoons.map((t) => this._telefoon(t)).join("") || '<p class="sub">Nog geen telefoon met de Home Assistant-app gekoppeld.</p>'}
        <p class="sub onder">Een nieuwe telefoon krijgt niets tot je hem hier aanzet. Een melding die geen enkele telefoon krijgt, verschijnt in Home Assistant.</p></section>
      ${!m.integraties.length ? '<section class="kaart"><p class="sub">Er is nog geen integratie die meldingen stuurt.</p></section>'
      : !actief.length ? '<section class="kaart"><p class="sub">Zet een telefoon aan om te kiezen welke meldingen hij krijgt. Tot die tijd verschijnen meldingen in Home Assistant.</p></section>'
      : m.integraties.map((i) => this._meldingTabel(i, actief)).join("")}`;
  }

  _telefoon(t) {
    const test = this._tests[t.dienst];
    const sub = [t.gebruiker, t.bereikbaar ? "" : "niet gevonden in Home Assistant"].filter(Boolean).map(esc).join(" · ");
    return `<div class="telefoon">
      <div class="wie"><div>${esc(t.naam)}</div>${sub ? `<div class="sub">${sub}</div>` : ""}
        <div class="sub ${test?.fout ? "fout-tekst" : ""}" role="status">${esc(test?.tekst)}</div></div>
      ${t.bereikbaar ? `<button class="link" data-actie="melding-test" data-dienst="${esc(t.dienst)}" aria-label="Testmelding sturen naar ${esc(t.naam)}" ${test?.bezig ? "disabled" : ""}>Testmelding</button>` : ""}
      <button class="schakelaar ${t.aan ? "aan" : ""}" role="switch" aria-checked="${t.aan}" aria-label="Meldingen naar ${esc(t.naam)}" data-actie="melding-telefoon" data-dienst="${esc(t.dienst)}" data-aan="${t.aan}"><span></span></button>
    </div>`;
  }

  _meldingTabel(integratie, telefoons) {
    const kop = telefoons.map((t) => `<th scope="col">${esc(t.gebruiker || t.naam)}${telefoons.filter((x) => x.gebruiker === t.gebruiker).length > 1 && t.gebruiker ? `<span>${esc(t.naam)}</span>` : ""}</th>`).join("");
    const rijen = integratie.soorten.map((s) => `<tr><th scope="row">${esc(s.naam)}<span>${esc(s.uitleg)}</span></th>
      ${telefoons.map((t) => {
        const aan = (t.soorten[integratie.domein] || []).includes(s.id);
        return `<td><button class="vink ${aan ? "aan" : ""}" role="checkbox" aria-checked="${aan}" aria-label="${esc(s.naam)} naar ${esc(t.naam)}" data-actie="melding-soort" data-dienst="${esc(t.dienst)}" data-domein="${esc(integratie.domein)}" data-soort="${esc(s.id)}" data-aan="${aan}"><span></span></button></td>`;
      }).join("")}</tr>`).join("");
    return `<section class="kaart"><h2>${esc(integratie.naam)}</h2>
      <div class="tabelvak"><table><thead><tr><td></td>${kop}</tr></thead><tbody>${rijen}</tbody></table></div></section>`;
  }

  // -- formulier --------------------------------------------------------------

  _naarInvoer(tarief) {
    return Object.fromEntries(Object.entries(tarief).map(([k, v]) => [k, typeof v === "number" ? invoer(v) : v ?? ""]));
  }

  // Een nieuw tarief begint met de waarden van het laatste.
  _voorstel(soort) {
    const laatste = this._data.tarieven[soort].at(-1);
    const jaar = new Date().getFullYear() + 1;
    if (laatste) return { ...this._naarInvoer(laatste), vanaf: laatste.vanaf === `${jaar}-01-01` ? "" : `${jaar}-01-01` };
    return { vanaf: "", wijze: "vast" };
  }

  _leesFormulier() {
    const form = this._main.querySelector("form");
    if (form) for (const veld of form.querySelectorAll("[name]")) this._form.waarden[veld.name] = veld.value;
  }

  _bewaarFormulier() {
    this._leesFormulier();
    const f = this._form;
    const w = f.waarden;
    const fouten = [];
    const getal = (naam, label) => {
      const n = leesGetal(w[naam]);
      if (Number.isNaN(n)) fouten.push(`${label} is geen getal`);
      return n;
    };
    if (f.soort === "maandbedragen") {
      const nieuw = {};
      for (const [id, naam] of Object.entries(CONTRACTEN)) nieuw[id] = { bedrag: getal(`${id}_bedrag`, naam), vanaf: w[`${id}_vanaf`] || null };
      if (!fouten.length) return void this._opslaan((n) => (n.maandbedragen = nieuw));
    } else {
      const tarief = { vanaf: w.vanaf || null, wijze: w.wijze || "vast" };
      for (const [naam, label] of this._getallen(f.soort, tarief.wijze)) tarief[naam] = getal(naam, label);
      if (tarief.wijze === "dynamisch") tarief.prijs_entiteit = w.prijs_entiteit || "";
      if (!fouten.length) {
        return void this._opslaan((n) => {
          if (f.index === null) n.tarieven[f.soort].push(tarief);
          else n.tarieven[f.soort][f.index] = tarief;
        });
      }
    }
    f.fout = fouten.join(". ");
    this._render();
  }

  _getallen(soort, wijze) {
    const per = SOORTEN[soort].eenheid;
    if (wijze === "salderen") return [];
    if (soort === "teruglevering") return [["vergoeding", `Vergoeding per ${per}`], ["kosten", `Terugleverkosten per ${per}`]];
    return [
      ...(wijze === "dynamisch" ? [["opslag", `Opslag per ${per}`], ["belasting", `Belasting per ${per}`]] : [["prijs", `Prijs per ${per}`]]),
      ["vast_jaar", "Vaste kosten per jaar"],
    ];
  }

  // Sensoren met een prijs per kWh of m³, zonder die van Configuratie zelf.
  _prijssensoren(soort, huidig) {
    const per = SOORTEN[soort].eenheid === "kWh" ? /^(€|EUR)\/kWh$/i : /^(€|EUR)\/m(³|3)$/i;
    const lijst = Object.values(this._hass.states)
      .filter((s) => s.entity_id.startsWith("sensor.") && !s.entity_id.startsWith("sensor.totale_") && per.test(s.attributes.unit_of_measurement || ""))
      .map((s) => [s.entity_id, s.attributes.friendly_name || s.entity_id])
      .sort((a, b) => a[1].localeCompare(b[1], "nl"));
    if (huidig && !lijst.some(([id]) => id === huidig)) lijst.unshift([huidig, `${huidig} (niet gevonden)`]);
    return lijst;
  }

  _veld(naam, label, uitleg = "") {
    return `<label class="veld"><span>${label}</span>
      <span class="euro"><i>€</i><input name="${naam}" type="text" ${naam === "vast_jaar" ? "" : 'inputmode="decimal"'} autocomplete="off" value="${esc(this._form.waarden[naam])}"></span>
      ${uitleg ? `<small>${uitleg}</small>` : ""}</label>`;
  }

  _datumVeld(naam, uitleg) {
    return `<label class="veld"><span>Geldt vanaf</span><input name="${naam}" type="date" value="${esc(this._form.waarden[naam])}"><small>${uitleg}</small></label>`;
  }

  _knoppen(metWissen) {
    const f = this._form;
    const uit = this._bezig ? "disabled" : "";
    return `${f.fout ? `<p class="fout" role="alert">${esc(f.fout)}</p>` : ""}
      ${f.wissen ? `<p class="fout">Dit tarief verwijderen?</p><div class="knoppen">
        <button type="button" class="knop gevaar" data-actie="wis-zeker" ${uit}>Verwijderen</button>
        <button type="button" class="knop licht" data-actie="wis-niet" ${uit}>Behouden</button></div>`
      : `<div class="knoppen">
        <button class="knop" ${uit}>Opslaan</button>
        <button type="button" class="knop licht" data-actie="annuleer" ${uit}>Annuleren</button>
        ${metWissen ? `<button type="button" class="link gevaar" data-actie="wis" ${uit}>Verwijderen</button>` : ""}</div>`}`;
  }

  _formulier(soort) {
    const w = this._form.waarden;
    const wijzen = soort === "teruglevering"
      ? [["vast", "Vaste vergoeding"], ["salderen", "Salderen: zelfde prijs als stroom"]]
      : SOORTEN[soort].dynamisch ? [["vast", "Vast"], ["dynamisch", "Dynamisch"]] : null;
    const wijze = w.wijze || "vast";
    const uitleg = {
      vast_jaar: soort === "water" ? "Vastrecht. Leeg: niet bekend." : "Levering en netbeheer, min de belastingvermindering. Mag negatief zijn. Leeg: niet bekend.",
      prijs: "Inclusief belasting en btw.",
    };
    return `<form>
      <div class="velden">
        ${this._datumVeld("vanaf", "Leeg: van het begin af")}
        ${wijzen ? `<label class="veld"><span>Soort tarief</span><select name="wijze">${wijzen.map(([id, naam]) => `<option value="${id}" ${id === wijze ? "selected" : ""}>${naam}</option>`).join("")}</select></label>` : ""}
        ${wijze === "dynamisch" ? `<label class="veld"><span>Sensor met de actuele prijs</span><select name="prijs_entiteit"><option value="">Kies een sensor</option>${this._prijssensoren(soort, w.prijs_entiteit).map(([id, naam]) => `<option value="${esc(id)}" ${id === w.prijs_entiteit ? "selected" : ""}>${esc(naam)}</option>`).join("")}</select><small>Opslag en belasting komen er nog bij.</small></label>` : ""}
        ${this._getallen(soort, wijze).map(([naam, label]) => this._veld(naam, label, uitleg[naam])).join("")}
      </div>
      ${this._knoppen(this._form.index !== null)}
    </form>`;
  }

  // -- weergave ---------------------------------------------------------------

  _render() {
    if (!this._main) return;
    this._tabs.innerHTML = TABS.map(([id, naam]) => `<button role="tab" aria-selected="${id === this._tab}" class="${id === this._tab ? "actief" : ""}" data-actie="tab" data-waarde="${id}">${naam}</button>`).join("");
    if (this._tab === "meldingen") return this._zetMeldingen();
    if (this._tab === "sensoren") return void (this._main.innerHTML = this._sensorenTab());
    if (!this._data) {
      this._main.innerHTML = this._fout
        ? `<section class="kaart waarschuwing">Tarieven laden mislukt: ${esc(this._fout)} <button class="link" data-actie="opnieuw">Opnieuw</button></section>`
        : '<section class="kaart">Laden…</section>';
      return;
    }
    this._main.innerHTML = `
      ${this._fout ? `<section class="kaart waarschuwing">Verversen mislukt: ${esc(this._fout)} <button class="link" data-actie="opnieuw">Opnieuw</button></section>` : ""}
      <section class="raster">${Object.entries(SOORTEN).map(([soort, s]) => `<div class="tegel">
        <div class="label"><i class="stip" style="background:var(${s.kleur})"></i>${s.naam} nu</div>
        <div class="middel">${prijs(this._data.prijzen[soort])}</div>
        <div class="sub">per ${s.eenheid}</div></div>`).join("")}</section>
      ${Object.keys(SOORTEN).map((soort) => this._soortKaart(soort)).join("")}
      ${this._maandKaart()}
      <section class="kaart"><p class="sub">Bedragen zijn inclusief btw. Een tarief gaat vanzelf in op de ingangsdatum; het oudste geldt ook voor de tijd ervoor. Kosten van stroom en gas die Home Assistant al heeft berekend, veranderen niet als je een oud tarief aanpast.</p></section>`;
  }

  // Opnieuw tekenen zonder de toetsenbordfocus kwijt te raken.
  _zetMeldingen() {
    const { actie, dienst, domein, soort } = this.shadowRoot.activeElement?.dataset || {};
    this._main.innerHTML = this._meldingenTab();
    if (!actie?.startsWith("melding")) return;
    [...this._main.querySelectorAll(`[data-actie="${actie}"]`)]
      .find((el) => el.dataset.dienst === dienst && el.dataset.domein === domein && el.dataset.soort === soort)
      ?.focus({ preventScroll: true });
  }

  _soortKaart(soort) {
    const s = SOORTEN[soort];
    const lijst = this._data.tarieven[soort];
    const f = this._form?.soort === soort ? this._form : null;
    const dag = vandaag();
    const nu = Math.max(0, lijst.findLastIndex((t) => (t.vanaf || "") <= dag));
    const rijen = lijst.map((t, i) => {
      if (f?.index === i) return `<div class="tarief open">${this._formulier(soort)}</div>`;
      const [groot, klein] = this._omschrijving(soort, t);
      const kop = t.vanaf ? `Vanaf ${datum(t.vanaf)}` : lijst[i + 1] ? `Tot ${datum(lijst[i + 1].vanaf)}` : "Doorlopend";
      return `<div class="tarief">
        <div class="wanneer"><span>${kop}</span>${i === nu ? '<span class="chip goed">geldt nu</span>' : (t.vanaf || "") > dag ? '<span class="chip">gepland</span>' : ""}</div>
        <div class="wat"><div>${groot}</div>${klein ? `<div class="sub">${klein}</div>` : ""}</div>
        <button class="link" data-actie="wijzig" data-soort="${soort}" data-index="${i}" aria-label="${s.naam}: ${kop} wijzigen" ${this._form ? "disabled" : ""}>Wijzigen</button>
      </div>`;
    }).join("");
    return `<section class="kaart">
      <div class="rij"><h2><i class="stip" style="background:var(${s.kleur})"></i>${s.naam}</h2>
        <button class="link" data-actie="nieuw" data-soort="${soort}" aria-label="${s.naam}: tarief toevoegen" ${this._form ? "disabled" : ""}>Tarief toevoegen</button></div>
      ${rijen || (f ? "" : '<p class="sub">Nog geen tarief. Andere integraties gebruiken zolang hun eigen instelling.</p>')}
      ${f?.index === null ? `<div class="tarief open">${this._formulier(soort)}</div>` : ""}
    </section>`;
  }

  _omschrijving(soort, t) {
    const per = SOORTEN[soort].eenheid;
    if (t.wijze === "salderen") return ["Salderen", "zelfde prijs als stroom"];
    if (soort === "teruglevering") return [`${prijs(t.vergoeding - t.kosten)} per ${per}`, `vergoeding ${prijs(t.vergoeding)}, kosten ${prijs(t.kosten)}`];
    const vast = t.vast_jaar === null ? "" : `vaste kosten ${bedrag(t.vast_jaar)} per jaar`;
    if (t.wijze === "vast") return [`${prijs(t.prijs)} per ${per}`, vast];
    const bron = this._hass.states[t.prijs_entiteit]?.attributes.friendly_name || t.prijs_entiteit;
    return ["Dynamisch", [`${esc(bron)} + ${prijs(t.opslag)} opslag + ${prijs(t.belasting)} belasting`, vast].filter(Boolean).join("<br>")];
  }

  _maandKaart() {
    const open = this._form?.soort === "maandbedragen";
    const inhoud = open
      ? `<form>${Object.entries(CONTRACTEN).map(([id, naam]) => `<fieldset><legend>${naam}</legend><div class="velden">
          ${this._veld(`${id}_bedrag`, "Bedrag per maand", "Leeg: geen balk in Energie.")}${this._datumVeld(`${id}_vanaf`, "Leeg: van het begin af")}</div></fieldset>`).join("")}
          ${this._knoppen(false)}</form>`
      : Object.entries(CONTRACTEN).map(([id, naam]) => {
        const m = this._data.maandbedragen[id];
        return `<div class="tarief"><div class="wanneer"><span>${naam}</span></div>
          <div class="wat"><div>${m ? `${bedrag(m.bedrag)} per maand` : "niet ingevuld"}</div>${m?.vanaf ? `<div class="sub">vanaf ${datum(m.vanaf)}</div>` : ""}</div></div>`;
      }).join("");
    return `<section class="kaart">
      <div class="rij"><h2>Maandbedragen</h2>${open ? "" : `<button class="link" data-actie="maandbedragen" aria-label="Maandbedragen wijzigen" ${this._form ? "disabled" : ""}>Wijzigen</button>`}</div>
      <p class="sub">Wat je per maand vooruitbetaalt. Energie zet de kosten van de maand ernaast.</p>
      ${inhoud}</section>`;
  }
}

const CSS = `
  :host {
    --tb-stroom: #4a90e2;
    --tb-terug: #7cb342;
    --tb-gas: #e5732f;
    --tb-water: #00acc1;
    --tb-groen: var(--success-color, #2fb46e);
    /* Donkerder groen: witte tekst erop haalt een contrast van 4,5:1. */
    --tb-groen-vol: var(--paneel-knop-kleur, color-mix(in srgb, var(--tb-groen) 78%, #000));
    --tb-op-groen: var(--paneel-knop-tekst, #fff);
    --tb-link: color-mix(in srgb, var(--primary-color) 60%, var(--primary-text-color));
    --tb-fout: color-mix(in srgb, var(--error-color, #db4437) 70%, var(--primary-text-color));
    --tb-rand: var(--divider-color, rgba(127,127,127,.25));
    --tb-kaart: var(--card-background-color, var(--ha-card-background, #fff));
    display: flex; flex-direction: column; height: 100%; box-sizing: border-box;
    padding-left: var(--safe-area-content-inset-left, 0px);
    padding-right: var(--safe-area-content-inset-right, 0px);
    background: var(--primary-background-color); color: var(--primary-text-color);
    font-family: var(--paper-font-body1_-_font-family, Roboto, system-ui, sans-serif);
    -webkit-font-smoothing: antialiased; font-variant-numeric: tabular-nums;
  }
  * { box-sizing: border-box; }
  button:active:not(:disabled) { opacity: .6; }
  :focus-visible { outline: 2px solid var(--tb-link); outline-offset: 2px; }
  .kop {
    flex: none; display: flex; align-items: center; gap: 4px;
    --tb-veilig-boven: var(--safe-area-inset-top, env(safe-area-inset-top, 0px));
    height: calc(var(--header-height, 56px) + var(--tb-veilig-boven));
    padding: var(--tb-veilig-boven) 12px 0;
    background: var(--app-header-background-color, var(--primary-color)); color: var(--app-header-text-color, #fff);
  }
  .titel { font-size: 20px; margin-left: 4px; }
  .tabs {
    flex: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
    padding: 8px max(8px, calc((100% - 944px) / 2));
    background: var(--primary-background-color); border-bottom: 1px solid var(--tb-rand);
  }
  .tabs button {
    min-height: 40px; border-radius: 20px; border: 1px solid var(--tb-rand); padding: 0 6px;
    background: var(--tb-kaart); color: var(--primary-text-color); font: inherit; font-size: 14px; cursor: pointer;
  }
  .tabs button.actief { background: var(--tb-groen-vol); border-color: var(--tb-groen-vol); color: var(--tb-op-groen); font-weight: 500; }
  .scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
  main { max-width: 960px; margin: 0 auto; padding: 12px 12px calc(24px + env(safe-area-inset-bottom)); display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
  h2 { font-size: 16px; font-weight: 500; margin: 0; display: flex; align-items: center; gap: 8px; }
  .kaart, .tegel { background: var(--tb-kaart); border-radius: var(--ha-card-border-radius, 12px); border: 1px solid var(--tb-rand); padding: 14px 16px; }
  .kaart { box-shadow: var(--ha-card-box-shadow, none); }
  .kaart.waarschuwing { border-color: var(--warning-color, #e6a100); }
  /* In beeld, ook als het vinkje dat mislukte ver naar beneden staat. */
  .vast { position: sticky; top: 8px; z-index: 1; }
  .raster { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .tegel { padding: 12px 14px; }
  .label { font-size: 12px; color: var(--secondary-text-color); display: flex; align-items: center; gap: 6px; }
  .middel { font-size: 18px; font-weight: 500; margin-top: 2px; }
  .sub { font-size: 13px; color: var(--secondary-text-color); margin: 4px 0 0; line-height: 1.4; }
  .stip { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; }
  .rij { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .chip { font-size: 12px; padding: 2px 8px; border-radius: 10px; white-space: nowrap; background: color-mix(in srgb, var(--secondary-text-color) 15%, transparent); color: var(--secondary-text-color); }
  .chip.goed { background: color-mix(in srgb, var(--tb-groen) 18%, transparent); color: color-mix(in srgb, var(--tb-groen) 60%, var(--primary-text-color)); }
  .tarief { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto; gap: 4px 16px; align-items: center; padding: 10px 0; border-top: 1px solid var(--tb-rand); margin-top: 8px; font-size: 14px; }
  .tarief + .tarief { margin-top: 0; }
  .tarief:last-child { padding-bottom: 0; }
  .tarief.open { display: block; padding-top: 14px; }
  .tarief .sub { margin-top: 2px; }
  .wanneer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .wat { overflow-wrap: anywhere; }
  .telefoon { display: flex; align-items: center; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--tb-rand); font-size: 14px; }
  .wie { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .wie .sub { margin-top: 2px; }
  .wie .sub:empty { display: none; }
  .fout-tekst { color: var(--tb-fout); }
  .onder { margin-top: 10px; }
  .schakelaar { flex: none; width: 52px; height: 32px; border-radius: 16px; border: none; padding: 0; background: color-mix(in srgb, var(--secondary-text-color) 45%, transparent); position: relative; cursor: pointer; transition: background .2s; }
  .schakelaar::after { content: ""; position: absolute; inset: -6px 0; }
  .schakelaar span { position: absolute; top: 4px; left: 4px; width: 24px; height: 24px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: transform .2s; }
  .schakelaar.aan { background: var(--tb-groen); }
  .schakelaar.aan span { transform: translateX(20px); }
  .tabelvak { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  /* break-word: de kolom groeit mee met het langste woord, zodat een naam heel blijft. */
  thead th { font-size: 13px; font-weight: 500; color: var(--secondary-text-color); padding: 4px 6px 8px; width: 96px; min-width: 72px; overflow-wrap: break-word; vertical-align: bottom; }
  tbody th { text-align: left; font-weight: 400; padding: 10px 8px 10px 0; min-width: 130px; }
  tbody tr { border-top: 1px solid var(--tb-rand); }
  th span { display: block; font-size: 13px; font-weight: 400; color: var(--secondary-text-color); line-height: 1.4; margin-top: 2px; }
  tbody td { text-align: center; padding: 0; }
  .vink { width: 48px; height: 48px; padding: 0; background: none; border: none; cursor: pointer; display: inline-grid; place-items: center; border-radius: 8px; }
  .vink span { width: 22px; height: 22px; border-radius: 5px; border: 2px solid var(--secondary-text-color); position: relative; }
  .vink.aan span { background: var(--tb-groen-vol); border-color: var(--tb-groen-vol); }
  .vink.aan span::after { content: ""; position: absolute; left: 5px; top: 1px; width: 5px; height: 10px; border: solid var(--tb-op-groen); border-width: 0 2px 2px 0; transform: rotate(45deg); }
  .kaal { margin: 0; }
  .afwijking span { overflow-wrap: anywhere; }
  .afwijking { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-left: 10px; border-left: 3px solid var(--warning-color, #e6a100); }
  .velden { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px 16px; }
  fieldset { border: none; padding: 0; margin: 14px 0 0; }
  legend { font-size: 14px; font-weight: 500; padding: 0; margin-bottom: 8px; }
  .veld { display: flex; flex-direction: column; gap: 4px; font-size: 13px; min-width: 0; }
  .veld small { font-size: 12px; color: var(--secondary-text-color); line-height: 1.35; }
  /* 16px: anders zoomt Safari (iOS) in bij het typen. */
  input, select { width: 100%; min-height: 44px; padding: 0 12px; font: inherit; font-size: 16px; color: var(--primary-text-color); background: var(--primary-background-color); border: 1px solid color-mix(in srgb, var(--secondary-text-color) 60%, transparent); border-radius: 8px; }
  .euro { position: relative; }
  .euro i { position: absolute; left: 12px; top: 0; line-height: 44px; font-style: normal; font-size: 16px; color: var(--secondary-text-color); }
  .euro input { padding-left: 30px; }
  .knoppen { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
  .knop { min-height: 44px; padding: 0 18px; border-radius: 22px; border: none; background: var(--tb-groen-vol); color: var(--tb-op-groen); font: inherit; font-weight: 500; cursor: pointer; }
  .knop.licht { background: transparent; color: color-mix(in srgb, var(--tb-groen) 60%, var(--primary-text-color)); border: 1px solid var(--tb-groen); }
  .knop.gevaar { background: transparent; color: var(--tb-fout); border: 1px solid var(--tb-fout); }
  .link { min-height: 44px; margin: -8px 0; padding: 0 4px; background: none; border: none; color: var(--tb-link); font: inherit; font-size: 14px; cursor: pointer; }
  .knoppen .link { margin: 0 0 0 auto; padding: 0 8px; }
  .link.gevaar { color: var(--tb-fout); }
  button:disabled { opacity: .45; cursor: default; }
  .fout { color: var(--tb-fout); font-size: 14px; margin: 14px 0 0; }
  @media (prefers-reduced-motion: reduce) { .schakelaar, .schakelaar span { transition: none; } }
  @media (min-width: 700px) { main { padding: 16px 24px 32px; gap: 16px; } }
  @media (max-width: 560px) {
    thead th { width: 62px; min-width: 62px; padding: 4px 2px 8px; font-size: 12px; }
    thead th span { font-size: 12px; }
    tbody th { min-width: 118px; }
    .tarief { grid-template-columns: minmax(0, 1fr) auto; }
    .wanneer { grid-column: 1; }
    .wat { grid-column: 1; grid-row: 2; }
    .tarief > .link { grid-column: 2; grid-row: 1 / 3; }
  }
`;

if (!customElements.get("configuratie-panel")) customElements.define("configuratie-panel", ConfiguratiePanel);
