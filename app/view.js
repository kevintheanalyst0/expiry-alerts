// Screens before the review: the first screen (two drop zones) and the column matching screen.
import { h, clear, Button, Banner, Dropzone } from "../kit/src/ui/index.js";

const header = (brand) => h("header", { class: "kit-header" }, h("div", { class: "kit-header-inner" }, h("span", { class: "kit-brand" }, brand), h("span", { class: "kit-title" }, "Qué vence")));

export function renderIntake(root, { brand, message, onContracts, onStock, onSample }) {
  clear(root);
  root.append(
    header(brand),
    h("main", { class: "kit-main ex-narrow" },
      h("div", { class: "ex-hero" }, h("h1", {}, "Que nada te agarre desprevenido"), h("p", {}, "Suelta tu lista de contratos, permisos y pólizas, y tu inventario con sus mínimos. Ves al instante qué vence y qué se está agotando, y qué correo te llegaría cada día.")),
      message ? Banner({ kind: message.kind, text: message.text }) : null,
      h("div", { class: "ex-drops" },
        Dropzone({ title: "Contratos, permisos y pólizas", hint: "Una fila por documento: nombre y fecha de vencimiento (y, si quieres, tipo, responsable y costo)", onFile: onContracts, onSample, sampleLabel: "Probar con datos de ejemplo" }),
        Dropzone({ title: "Inventario con mínimos", hint: "Una fila por producto: nombre, existencia y mínimo (y, si quieres, la sucursal)", onFile: onStock, privacy: "Cada archivo es opcional: puedes empezar con uno solo." }))));
}

export function renderMapping(root, { brand, title, headers, mapping, fields, previewRows, onConfirm, onCancel, message }) {
  clear(root);
  const selects = new Map(), required = new Set(fields.filter((f) => f.required).map((f) => f.key));
  const confirm = Button({ label: "Continuar", kind: "primary", onClick: () => onConfirm(Object.fromEntries([...selects].map(([k, el]) => [k, el.value || null]).filter(([, v]) => v))) });
  const hint = h("p", { class: "kit-hint", role: "status" });
  const validate = () => {
    const used = [...selects.values()].map((el) => el.value).filter(Boolean);
    const ok = [...required].every((k) => selects.get(k).value), unique = new Set(used).size === used.length;
    confirm.disabled = !(ok && unique);
    hint.textContent = !ok ? `Elige al menos: ${fields.filter((f) => f.required).map((f) => f.label.toLowerCase()).join(", ")}.` : !unique ? "Cada columna solo puede usarse una vez." : "";
  };
  const rows = fields.map((f) => {
    const select = h("select", { class: "ex-select", id: `map-${f.key}`, onchange: validate },
      h("option", { value: "" }, required.has(f.key) ? "— elige una columna —" : "— no tengo esta columna —"),
      headers.map((hd) => h("option", { value: hd, selected: mapping[f.key] === hd }, hd)));
    selects.set(f.key, select);
    return h("div", { class: "ex-map-row" }, h("label", { for: `map-${f.key}` }, f.label, required.has(f.key) ? h("span", { class: "req" }, "*") : null), select);
  });
  const preview = h("div", { class: "ex-preview kit-card" }, h("div", { class: "kit-card-title", style: "margin-bottom:8px" }, "Así se ve tu archivo"),
    h("div", { class: "ex-scroll" }, h("table", {}, h("thead", {}, h("tr", {}, headers.map((x) => h("th", {}, x)))), h("tbody", {}, previewRows.map((r) => h("tr", {}, r.map((v) => h("td", {}, v === null || v === undefined ? "" : String(v)))))))));
  root.append(header(brand), h("main", { class: "kit-main ex-narrow" },
    h("div", { class: "ex-hero" }, h("h1", {}, "Revisemos tus columnas"), h("p", {}, `No reconocimos todas las columnas del archivo de ${title} por su nombre. Dinos cuál es cuál.`)),
    message ? Banner({ kind: message.kind, text: message.text }) : null, h("div", { class: "ex-map" }, rows), hint,
    h("div", { style: "display:flex;gap:10px;flex-wrap:wrap" }, confirm, Button({ label: "Elegir otro archivo", onClick: onCancel })), preview));
  validate();
}
