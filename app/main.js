// Qué vence: drop the contracts file and/or the stock file, see what is due and the email that would arrive. All in the browser.
import { clear, Loading, parseFile, download, inlineFonts } from "../kit/src/ui/index.js";
import { parseBuffer, toRecords, IntakeError, isoToDay } from "../kit/src/core/index.js";
import { CONTRACT_FIELDS, STOCK_FIELDS, autoMapContracts, autoMapStock, mappingIsValid, sniff, prepareContracts, prepareStock, todayDay } from "../src/index.js";
import { renderReview } from "./review.js";
import { renderIntake, renderMapping } from "./view.js";
import { buildPageHtml } from "./page-file.js";

const BRAND = "Cuadra"; // commercial brand (site and demos only), one line to change
const VENDOR = "kit/vendor/";
const SAMPLE_TODAY = "2026-11-15"; // the sample is a snapshot; real files use today's date in Mexico
const app = document.getElementById("app");
const KINDS = {
  contracts: { fields: CONTRACT_FIELDS, autoMap: autoMapContracts, prepare: prepareContracts, label: "contratos", other: "stock" },
  stock: { fields: STOCK_FIELDS, autoMap: autoMapStock, prepare: prepareStock, label: "inventario", other: "contracts" },
};
const state = { contracts: null, stock: null, today: todayDay(), source: "", flash: null, review: null, pending: null };

const plural = (n, one, many) => (n === 1 ? one : many);
const num = (n) => n.toLocaleString("es-MX");

function showIntake(message) {
  state.review = null; state.pending = null;
  renderIntake(app, { brand: BRAND, message, onContracts: (f) => load("contracts", f), onStock: (f) => load("stock", f), onSample: loadSample });
}

async function load(kind, file) {
  clear(app); app.append(Loading("Leyendo tu archivo…"));
  try {
    const parsed = await parseFile(file, { vendorBase: VENDOR });
    const k = KINDS[kind], table = [...parsed.tables].sort((a, b) => k.autoMap(a.headers).missingRequired.length - k.autoMap(b.headers).missingRequired.length)[0];
    if (sniff(table.headers) === k.other) {
      const msg = { kind: "error", text: `Ese archivo parece ser de ${KINDS[k.other].label}, no de ${k.label}. Suéltalo en el otro recuadro.` };
      state.contracts || state.stock ? (state.flash = msg, showReview()) : showIntake(msg); return;
    }
    state.pending = { kind, name: file.name, table, mapping: k.autoMap(table.headers).mapping };
    if (!mappingIsValid(k.fields, state.pending.mapping) || new URLSearchParams(location.search).has("mapping")) showMapping(); else accept();
  } catch (err) {
    const msg = { kind: "error", text: err instanceof IntakeError ? err.message : "No pudimos leer el archivo. Inténtalo con otro." };
    state.contracts || state.stock ? (state.flash = msg, showReview()) : showIntake(msg);
  }
}

function accept() {
  const { kind, name, table, mapping } = state.pending, k = KINDS[kind];
  const { rows, dropped } = k.prepare(toRecords(table), mapping);
  state.pending = null;
  if (rows.length === 0) { state.flash = { kind: "error", text: `No encontramos filas válidas en el archivo de ${k.label}. Revisa que elegiste bien las columnas.` }; state.contracts || state.stock ? showReview() : showIntake(state.flash); return; }
  state[kind] = { rows, dropped, name };
  state.source = [state.contracts && state.contracts.name, state.stock && state.stock.name].filter(Boolean).join(" + ");
  if (dropped) state.flash = { kind: "info", text: `${num(dropped)} ${plural(dropped, "fila se omitió", "filas se omitieron")} del archivo de ${k.label} porque estaban incompletas.` };
  showReview();
}

async function loadSample() {
  clear(app); app.append(Loading("Cargando datos de ejemplo…"));
  try {
    const get = async (f) => parseBuffer(new Uint8Array(await (await fetch(`data/${f}`)).arrayBuffer()), f).tables[0];
    const [c, s] = await Promise.all([get("contratos-ejemplo.csv"), get("inventario-ejemplo.csv")]);
    state.contracts = { ...prepareContracts(toRecords(c), autoMapContracts(c.headers).mapping), name: "contratos de ejemplo" };
    state.stock = { ...prepareStock(toRecords(s), autoMapStock(s.headers).mapping), name: "inventario de ejemplo" };
    state.today = isoToDay(SAMPLE_TODAY); state.source = "datos de ejemplo"; state.flash = null;
    showReview();
  } catch {
    showIntake({ kind: "error", text: "No se pudieron cargar los datos de ejemplo." });
  }
}

function showMapping(message) {
  const { kind, table, mapping, name } = state.pending, k = KINDS[kind];
  renderMapping(app, {
    brand: BRAND, title: k.label, headers: table.headers, mapping, fields: k.fields, message,
    previewRows: table.rows.slice(0, 4),
    onConfirm: (m) => { state.pending.mapping = m; accept(); },
    onCancel: () => { state.pending = null; state.contracts || state.stock ? showReview() : showIntake(); },
  });
}

const pick = (kind) => Object.assign(document.createElement("input"), { type: "file", accept: ".xlsx,.xls,.csv,.txt", hidden: true });
const inputs = { contracts: pick(), stock: pick() };
for (const [kind, el] of Object.entries(inputs)) { el.addEventListener("change", () => { const f = el.files[0]; el.value = ""; if (f) load(kind, f); }); document.body.append(el); }

function showReview() {
  const keepToday = state.review ? state.review.today : null;
  clear(app);
  state.review = renderReview(app, {
    contracts: state.contracts ? state.contracts.rows : [], stock: state.stock ? state.stock.rows : [], today: keepToday ?? state.today, brand: BRAND, source: state.source, mode: "app",
    handlers: {
      vendorBase: VENDOR,
      onChangeFiles: () => { state.contracts = state.stock = null; state.flash = null; showIntake(); },
      onAddContracts: () => inputs.contracts.click(), onAddStock: () => inputs.stock.click(),
      onSave: () => savePage(),
    },
  });
  if (state.flash) { const f = state.flash; state.flash = null; const el = document.createElement("div"); el.className = `kit-banner ${f.kind}`; el.textContent = f.text; state.review.notes.prepend(el); }
}

async function savePage({ deliver = true } = {}) {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.text(); };
  const [tokens, kit, css, viewer] = await Promise.all(["kit/src/styles/tokens.css", "kit/src/styles/kit.css", "app/expiry.css", "app/viewer.bundle.js"].map(get));
  const html = buildPageHtml({ contracts: state.contracts ? state.contracts.rows : [], stock: state.stock ? state.stock.rows : [], today: state.review.today, brand: BRAND, source: state.source, assets: { css: `${await inlineFonts(tokens)}\n${kit}\n${css}`, viewer } });
  if (deliver) download(`que-vence-${new Date().toISOString().slice(0, 10)}.html`, html, "text/html;charset=utf-8");
  return html;
}

window.__app = { state, loadFile: (kind, f) => load(kind, f), buildCopy: () => savePage({ deliver: false }), showReview };
showIntake();
if (new URLSearchParams(location.search).has("sample")) loadSample();
