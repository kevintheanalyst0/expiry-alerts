// The warning email, in plain Spanish. Returns {subject, text, html}; sending is somebody else's job (mime.js, smtp.js).
import { fmt } from "../kit/src/core/format.js";

const SECTIONS = [
  { id: "expired", title: "Ya vencieron", color: "#d92d20", pick: (i) => i.kind_ === "contract" && i.rank === 5 },
  { id: "d7", title: "Vencen en 7 días o menos", color: "#e07b1a", pick: (i) => i.kind_ === "contract" && i.rank === 4 },
  { id: "d15", title: "Vencen en 15 días o menos", color: "#d99a06", pick: (i) => i.kind_ === "contract" && i.rank === 3 },
  { id: "d30", title: "Vencen en 30 días o menos", color: "#0071e3", pick: (i) => i.kind_ === "contract" && i.rank === 2 },
  { id: "d60", title: "Vencen en 60 días o menos", color: "#6e6e73", pick: (i) => i.kind_ === "contract" && i.rank === 1 },
  { id: "out", title: "Se agotaron", color: "#d92d20", pick: (i) => i.kind_ === "stock" && i.rank === 2 },
  { id: "low", title: "Están por debajo del mínimo", color: "#e07b1a", pick: (i) => i.kind_ === "stock" && i.rank === 1 },
];
const plural = (n, one, many) => (n === 1 ? one : many);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const num = (n) => fmt.int(n);

function daysText(days) {
  if (days < 0) return `venció hace ${-days} ${plural(-days, "día", "días")}`;
  if (days === 0) return "vence hoy";
  return `faltan ${days} ${plural(days, "día", "días")}`;
}
/** One line per item: what it is, and what to do about it. */
export function describe(item) {
  if (item.kind_ === "contract") {
    const what = [item.kind, item.name].filter(Boolean).join(" · ");
    const bits = [`${fmt.date(item.expiry)} (${daysText(item.days)})`];
    if (item.owner) bits.push(`responsable: ${item.owner}`);
    if (item.cost > 0) bits.push(`${fmt.money(item.cost)} al mes`);
    return { title: what, detail: bits.join(" · ") };
  }
  const where = item.branch ? ` · ${item.branch}` : "";
  const detail = item.onHand <= 0 ? `ya no queda nada (el mínimo es ${num(item.min)})` : `quedan ${num(item.onHand)} y el mínimo es ${num(item.min)} (faltan ${num(item.missing)})`;
  return { title: `${item.product}${where}`, detail };
}

export function subjectFor(fire, today) {
  const expired = fire.filter((i) => i.kind_ === "contract" && i.rank === 5).length;
  const soon = fire.filter((i) => i.kind_ === "contract" && i.rank < 5).length;
  const stock = fire.filter((i) => i.kind_ === "stock").length;
  const parts = [];
  if (expired) parts.push(`${expired} ${plural(expired, "vencido", "vencidos")}`);
  if (soon) parts.push(`${soon} por vencer`);
  if (stock) parts.push(`${stock} por agotarse`);
  return `Aviso: ${parts.join(", ")} · ${fmt.date(today)}`;
}

/**
 * fire: the items that reached a new level today (from decide()). summary: totals of everything currently due (summarize()).
 * options: firstRun, brand (white-label: the client's name; the demo says "Cuadra"), attachmentName.
 */
export function buildEmail({ fire, summary, today, firstRun = false, brand = "", attachmentName = "" }) {
  const sections = SECTIONS.map((s) => ({ ...s, items: fire.filter(s.pick).sort((a, b) => (a.days ?? -a.missing) - (b.days ?? -b.missing)) })).filter((s) => s.items.length);
  const intro = firstRun
    ? "Este es tu primer aviso: te dice todo lo que hoy ya está por vencer o por agotarse. De aquí en adelante solo te avisaremos de lo nuevo."
    : "Esto es lo nuevo desde el último aviso.";
  const closing = [
    "Cada cosa se avisa una sola vez. Si renuevas un contrato o repones un producto, el aviso se reinicia solo.",
    attachmentName ? `En el archivo adjunto (${attachmentName}) ves todo junto; ábrelo con doble clic, funciona sin internet.` : "",
  ].filter(Boolean);
  const totals = `Hoy hay ${summary.expired} ${plural(summary.expired, "vencido", "vencidos")}, ${summary.within30 - summary.expired > 0 ? summary.within30 - summary.expired : 0} que vencen en 30 días o menos y ${summary.out + summary.low} ${plural(summary.out + summary.low, "producto", "productos")} por debajo del mínimo.`;

  const textLines = [intro, ""];
  for (const s of sections) { textLines.push(s.title.toUpperCase()); for (const i of s.items) { const d = describe(i); textLines.push(`- ${d.title}: ${d.detail}`); } textLines.push(""); }
  textLines.push(totals, "", ...closing, ...(brand ? ["", brand] : []));

  const block = (s) => `<tr><td style="padding:22px 0 6px"><div style="font:600 13px/1.2 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.04em;text-transform:uppercase;color:${s.color}">${esc(s.title)} · ${s.items.length}</div></td></tr>` +
    s.items.map((i) => { const d = describe(i); return `<tr><td style="padding:10px 14px;margin:0;border-left:3px solid ${s.color};background:#fafafc"><div style="font:600 15px/1.35 -apple-system,Segoe UI,Arial,sans-serif;color:#1d1d1f">${esc(d.title)}</div><div style="font:400 14px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:#6e6e73;margin-top:2px">${esc(d.detail)}</div></td></tr><tr><td style="height:8px"></td></tr>`; }).join("");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f5f5f7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px"><tr><td style="padding:28px 28px 24px">
<div style="font:700 22px/1.25 -apple-system,Segoe UI,Arial,sans-serif;color:#1d1d1f">${esc(subjectFor(fire, today).replace(/^Aviso: /, "").replace(/ · .*$/, ""))}</div>
<div style="font:400 14px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#6e6e73;margin-top:6px">${esc(intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${sections.map(block).join("")}</table>
<div style="font:400 14px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#1d1d1f;margin-top:22px;padding-top:16px;border-top:1px solid #e5e5ea">${esc(totals)}</div>
${closing.map((l) => `<div style="font:400 13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#8e8e93;margin-top:8px">${esc(l)}</div>`).join("")}
${brand ? `<div style="font:600 13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#8e8e93;margin-top:14px">${esc(brand)}</div>` : ""}
</td></tr></table></td></tr></table></body></html>`;
  return { subject: subjectFor(fire, today), text: textLines.join("\n"), html, sections: sections.map((s) => ({ id: s.id, title: s.title, color: s.color, items: s.items.map(describe) })) };
}
