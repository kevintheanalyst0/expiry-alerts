// The page that answers "what is due?": totals, lanes by urgency, the products below their minimum, and the email as it would arrive.
import { h, clear, download, loadScript } from "../kit/src/ui/dom.js";
import { Button, Card, KpiTile } from "../kit/src/ui/components.js";
import { fmt } from "../kit/src/core/format.js";
import { dayToISO, isoToDay } from "../kit/src/core/values.js";
import { toCsv, toXlsx } from "../kit/src/core/exporters.js";
import { assess, summarize } from "../src/warnings.js";
import { buildEmail, describe } from "../src/email.js";

const LANES = [
  { rank: 5, title: "Ya vencieron", color: "#d92d20" }, { rank: 4, title: "En 7 días o menos", color: "#e07b1a" },
  { rank: 3, title: "En 15 días o menos", color: "#d99a06" }, { rank: 2, title: "En 30 días o menos", color: "#0071e3" }, { rank: 1, title: "En 60 días o menos", color: "#6e6e73" },
];
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const plural = (n, one, many) => (n === 1 ? one : many);

/**
 * root: element. data: {contracts, stock, today (day number), brand, source}. mode: "app" (can change files) or "viewer".
 * handlers (app): onChangeFiles, onAddContracts, onAddStock, vendorBase.
 */
export function renderReview(root, { contracts = [], stock = [], today, brand = "", source = "", mode = "app", handlers = {} }) {
  const ui = { owner: "", kind: "", search: "", showAllStock: false };
  let current = today;
  const owners = [...new Set(contracts.map((c) => c.owner).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const kinds = [...new Set(contracts.map((c) => c.kind).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

  // ----- header
  const dateInput = h("input", { type: "date", class: "kit-input ex-date", value: dayToISO(current), "aria-label": "Fecha de hoy", onchange: (e) => { const d = e.target.value && isoToDay(e.target.value); if (d) { current = d; update(); } } });
  const header = h("header", { class: "kit-header" }, h("div", { class: "kit-header-inner" },
    brand && h("span", { class: "kit-brand" }, brand), h("span", { class: "kit-title" }, `Qué vence${source ? " · " + source : ""}`), h("span", { class: "kit-spacer" }),
    h("label", { class: "ex-today" }, h("span", {}, "Hoy es"), dateInput),
    mode === "app" && handlers.onSave && Button({ label: "Guardar", small: true, title: "Guardar esta página como un solo archivo para mandarla por correo o chat", onClick: handlers.onSave }),
    mode === "app" && handlers.onChangeFiles && Button({ label: "Cambiar archivos", small: true, kind: "kit-hide-mobile", onClick: handlers.onChangeFiles })));

  const notes = h("div", { class: "ex-notes" });
  const kpis = h("div", { class: "kit-grid" });
  const tiles = [["Ya vencieron", "expired"], ["Vencen en 30 días o menos", "within30"], ["Vencen entre 31 y 60 días", "d60"], ["Productos por debajo del mínimo", "stock"]].map(([label]) => KpiTile({ label, className: "span-3" }));
  tiles.forEach((t) => kpis.append(t.el));

  // ----- filters
  const search = h("input", { type: "search", class: "kit-input", placeholder: "Buscar un contrato…", "aria-label": "Buscar un contrato", oninput: (e) => { ui.search = e.target.value; render(); } });
  const select = (label, values, key) => h("select", { class: "ex-select", "aria-label": label, onchange: (e) => { ui[key] = e.target.value; render(); } }, h("option", { value: "" }, label), values.map((v) => h("option", { value: v }, v)));
  const filters = h("div", { class: "ex-filters" }, search, kinds.length > 1 && select("Todos los tipos", kinds, "kind"), owners.length > 1 && select("Todos los responsables", owners, "owner"));

  const lanes = h("div", { class: "ex-lanes" });
  const later = h("p", { class: "kit-hint" });
  const contractsCard = Card({ title: "Contratos, permisos y pólizas", sub: "ordenados por urgencia", children: [filters, lanes, later] });
  const stockBody = h("tbody"), stockMore = h("div", { class: "ex-more" }), stockNote = h("p", { class: "kit-hint" });
  const stockCard = Card({ title: "Productos por debajo del mínimo", sub: "lo que falta para volver al mínimo", children: [
    h("div", { class: "kit-table-wrap" }, h("table", { class: "ex-table ex-stock" }, h("thead", {}, h("tr", {}, h("th", {}, "Producto"), h("th", { class: "ex-hide-sm" }, "Sucursal"), h("th", { class: "num" }, "Hay"), h("th", { class: "num" }, "Mínimo"), h("th", { class: "num" }, "Faltan"), h("th", {}, ""))), stockBody)), stockMore, stockNote] });
  const previewBody = h("div", { class: "ex-mail" });
  const previewCard = Card({ title: "Así te llegaría el aviso", sub: "el primer correo; después solo lo nuevo", children: [previewBody] });
  const exportBar = h("div", { class: "ex-actions" },
    Button({ label: "Descargar CSV", small: true, onClick: () => download(`avisos-${dayToISO(current)}.csv`, toCsv(exportCols, exportRows()), "text/csv;charset=utf-8") }),
    mode === "app" && Button({ label: "Descargar Excel", small: true, onClick: async () => { await loadScript(`${handlers.vendorBase || ""}sheetjs/xlsx.full.min.js`); download(`avisos-${dayToISO(current)}.xlsx`, toXlsx({ XLSX: window.XLSX, sheetName: "Avisos", columns: exportCols, rows: exportRows() }), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); } }));

  root.classList.add("kit"); document.body.classList.add("kit");
  clear(root);
  root.append(header, h("main", { class: "kit-main ex-main" }, notes, kpis, contracts.length ? contractsCard : null, stock.length ? stockCard : null, previewCard, exportBar,
    h("p", { class: "kit-foot" }, mode === "viewer" ? "Esta página es un archivo suelto: no se conecta a nada. Cambia la fecha de arriba para ver qué avisaría otro día." : "Tus archivos se procesan en tu navegador y no se suben a ningún servidor.")));

  const exportCols = [{ key: "kind", label: "Qué" }, { key: "what", label: "Detalle" }, { key: "level", label: "Situación" }, { key: "date", label: "Fecha de vencimiento" }, { key: "owner", label: "Responsable" }];
  let assessed = null;
  const levelName = (i) => (i.kind_ === "contract" ? ({ 5: "Vencido", 4: "7 días o menos", 3: "15 días o menos", 2: "30 días o menos", 1: "60 días o menos" })[i.rank] : i.rank === 2 ? "Agotado" : "Bajo mínimo");
  const due = () => [...assessed.contracts, ...assessed.stock].filter((i) => i.rank > 0);
  function exportRows() { return due().map((i) => ({ kind: i.kind_ === "contract" ? (i.kind || "Contrato") : "Producto", what: i.kind_ === "contract" ? i.name : `${i.product}${i.branch ? " · " + i.branch : ""}`, level: levelName(i), date: i.kind_ === "contract" ? dayToISO(i.expiry) : "", owner: i.owner || "" })); }

  function matches(c) {
    if (ui.kind && c.kind !== ui.kind) return false;
    if (ui.owner && c.owner !== ui.owner) return false;
    return !ui.search || norm(`${c.name} ${c.kind} ${c.owner}`).includes(norm(ui.search));
  }
  function laneItem(c) {
    const d = describe(c);
    return h("li", { class: "ex-item", style: `--lane:${LANES.find((l) => l.rank === c.rank).color}` }, h("div", { class: "ex-item-title" }, d.title), h("div", { class: "ex-item-detail" }, d.detail));
  }
  function render() {
    if (!assessed) return;
    const summary = summarize(assessed);
    // lanes
    clear(lanes);
    const visible = assessed.contracts.filter(matches);
    for (const lane of LANES) {
      const items = visible.filter((c) => c.rank === lane.rank).sort((a, b) => a.days - b.days);
      lanes.append(h("section", { class: "ex-lane", style: `--lane:${lane.color}`, "data-rank": String(lane.rank) },
        h("h3", {}, lane.title, h("span", { class: "ex-count" }, String(items.length))),
        items.length ? h("ul", {}, items.map(laneItem)) : h("p", { class: "kit-hint ex-empty" }, "Nada por ahora")));
    }
    const farther = visible.filter((c) => c.rank === 0).length;
    later.textContent = farther ? `Y ${farther} ${plural(farther, "contrato más vence", "contratos más vencen")} después de 60 días: todavía no hay nada que avisar.` : "";
    // stock
    const low = assessed.stock.filter((s) => s.rank > 0).sort((a, b) => b.rank - a.rank || b.missing - a.missing);
    clear(stockBody);
    for (const s of ui.showAllStock ? low : low.slice(0, 10)) {
      stockBody.append(h("tr", {}, h("td", { class: "name" }, s.product), h("td", { class: "ex-hide-sm" }, s.branch || "—"), h("td", { class: "num" }, fmt.int(s.onHand)), h("td", { class: "num" }, fmt.int(s.min)), h("td", { class: "num" }, fmt.int(s.missing)),
        h("td", {}, h("span", { class: `ex-pill ${s.rank === 2 ? "bad" : "warn"}` }, s.rank === 2 ? "Agotado" : "Bajo"))));
    }
    if (!low.length) stockBody.append(h("tr", {}, h("td", { colspan: "6", class: "ex-none" }, "Todo el inventario está en su mínimo o por encima.")));
    clear(stockMore);
    if (low.length > 10) stockMore.append(Button({ label: ui.showAllStock ? "Ver menos" : `Ver los ${low.length}`, small: true, onClick: () => { ui.showAllStock = !ui.showAllStock; render(); } }));
    stockNote.textContent = `Revisado con ${fmt.int(assessed.stock.length)} productos. Un producto se marca "Agotado" cuando ya no queda nada y "Bajo" cuando hay menos que su mínimo.`;
    // email preview
    clear(previewBody);
    const fire = due();
    if (!fire.length) previewBody.append(h("p", { class: "kit-hint" }, "Hoy no habría ningún aviso: nada está por vencer ni por agotarse."));
    else {
      const mail = buildEmail({ fire, summary, today: current, firstRun: true, brand: "" });
      previewBody.append(h("div", { class: "ex-mail-subject" }, h("span", {}, "Asunto"), mail.subject));
      for (const s of mail.sections) previewBody.append(h("div", { class: "ex-mail-sec", style: `--lane:${s.color}` }, h("h4", {}, `${s.title} · ${s.items.length}`), h("ul", {}, s.items.slice(0, 4).map((i) => h("li", {}, h("b", {}, i.title), " — ", i.detail)), s.items.length > 4 ? h("li", { class: "kit-hint" }, `…y ${s.items.length - 4} más`) : null)));
    }
  }
  function update() {
    assessed = assess({ contracts, stock, today: current });
    const s = summarize(assessed);
    const only30 = s.within30 - s.expired;
    tiles[0].update(String(s.expired), s.expired ? "ya pasó su fecha" : "ninguno", s.expired ? "bad" : "good");
    tiles[1].update(String(only30), only30 && s.monthlyCostWithin30 ? `${fmt.money(s.monthlyCostWithin30)} al mes entre todos` : "", only30 ? "warn" : "good", "");
    tiles[2].update(String(s.d60), "ya se puede ir preparando");
    tiles[3].update(String(s.out + s.low), s.out ? `${s.out} ${plural(s.out, "agotado", "agotados")}` : "", s.out ? "bad" : s.low ? "warn" : "good", s.out ? "bad" : "");
    render();
  }
  if (!contracts.length && mode === "app") notes.append(h("div", { class: "kit-banner info" }, "Falta el archivo de contratos, permisos y pólizas.", handlers.onAddContracts && Button({ label: "Agregarlo", small: true, onClick: handlers.onAddContracts })));
  if (!stock.length && mode === "app") notes.append(h("div", { class: "kit-banner info" }, "Falta el archivo de inventario con mínimos.", handlers.onAddStock && Button({ label: "Agregarlo", small: true, onClick: handlers.onAddStock })));
  update();
  return { update, setToday: (d) => { current = d; dateInput.value = dayToISO(d); update(); }, notes, get today() { return current; } };
}
