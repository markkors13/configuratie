/*
 * Configuratie – zijbalkpaneel voor Home Assistant.
 *
 * Eén bestand zonder build-stap of externe bibliotheken, in dezelfde stijl als
 * de Laadplanner, Energie, Warmtepomp, Zonnepanelen en Woning.
 *
 * Hier staan de tarieven die de andere integraties gebruiken. Alleen voor
 * beheerders. Elke wijziging wordt meteen als geheel opgeslagen.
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
const CONTRACTEN = { energie: "Stroom en gas samen", water: "Water" };

class ConfiguratiePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._data = null;
    // Open formulier: {soort, index (null = nieuw), waarden, fout, wissen}.
    this._form = null;
    this._bezig = false;
  }

  set hass(hass) {
    const eerste = !this._hass;
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (eerste) {
      this._bouw();
      this._laad();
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
    if (this._hass && this._main && !this._form) this._laad();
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
      <div class="scroll"><main></main></div>`;
    this._main = root.querySelector("main");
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
      this._bewaarFormulier();
    });
    root.addEventListener("change", (ev) => {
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
  .scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
  main { max-width: 960px; margin: 0 auto; padding: 12px 12px calc(24px + env(safe-area-inset-bottom)); display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
  h2 { font-size: 16px; font-weight: 500; margin: 0; display: flex; align-items: center; gap: 8px; }
  .kaart, .tegel { background: var(--tb-kaart); border-radius: var(--ha-card-border-radius, 12px); border: 1px solid var(--tb-rand); padding: 14px 16px; }
  .kaart { box-shadow: var(--ha-card-box-shadow, none); }
  .kaart.waarschuwing { border-color: var(--warning-color, #e6a100); }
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
  @media (min-width: 700px) { main { padding: 16px 24px 32px; gap: 16px; } }
  @media (max-width: 560px) {
    .tarief { grid-template-columns: minmax(0, 1fr) auto; }
    .wanneer { grid-column: 1; }
    .wat { grid-column: 1; grid-row: 2; }
    .tarief > .link { grid-column: 2; grid-row: 1 / 3; }
  }
`;

if (!customElements.get("configuratie-panel")) customElements.define("configuratie-panel", ConfiguratiePanel);
