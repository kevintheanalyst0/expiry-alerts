// In-browser self-test: real file loading, the numbers against an independent computation, moving the date, filters, the saved
// single-file page, odd and wrong files, privacy. Run with `npm run browser-test`.
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = document.getElementById("result");
const publish = (extra = {}) => { const body = JSON.stringify({ results, ...extra }); out.textContent = body; fetch("/__result", { method: "POST", body }).catch(() => {}); };
async function test(name, fn) {
  publish({ partial: true, running: name });
  try { const detail = await fn(); results.push({ name, ok: true, detail: detail ?? "" }); }
  catch (e) { results.push({ name, ok: false, detail: String((e && e.message) || e) }); }
  publish({ partial: true });
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const waitFor = async (fn, what, ms = 12000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(50); } throw new Error(`timeout: ${what}`); };

const frame = document.getElementById("app");
const win = frame.contentWindow;
await waitFor(() => frame.contentDocument.readyState === "complete" && win.__app, "app loaded", 15000);
const doc = frame.contentDocument;
const violations = [], errors = [];
win.addEventListener("securitypolicyviolation", (e) => violations.push(`${e.violatedDirective} ${e.blockedURI}`));
win.addEventListener("error", (e) => errors.push(e.message));

const q = (sel, d = doc) => d.querySelector(sel);
const qa = (sel, d = doc) => [...d.querySelectorAll(sel)];
const kpi = (label, d = doc) => qa(".kit-kpi", d).find((k) => k.textContent.startsWith(label))?.querySelector(".kit-kpi-value")?.textContent;
const csvFile = (name, text) => new File([text], name, { type: "text/csv" });
const click = (el) => el.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
const setValue = (el, v, ev = "change") => { el.value = v; el.dispatchEvent(new win.Event(ev, { bubbles: true })); };
const onReview = (d = doc) => q(".ex-lanes", d) || q(".ex-mail", d);
const laneCount = (rank, d = doc) => q(`.ex-lane[data-rank="${rank}"] .ex-count`, d)?.textContent;
const reset = () => { win.__app.state.contracts = win.__app.state.stock = null; win.__app.state.review = null; };

// independent expectation straight from the CSV text (plain arithmetic: split, parse, subtract, compare)
const csv = (t) => t.replace(/^﻿/, "").trim().split("\n").slice(1).map((l) => l.split(","));
const toDay = (iso) => Math.round(Date.parse(iso) / 86400000);
const contractsText = await (await fetch("../data/contratos-ejemplo.csv")).text();
const stockText = await (await fetch("../data/inventario-ejemplo.csv")).text();
const C = csv(contractsText).map((r) => ({ name: r[2], expiry: toDay(r[5]) }));
const S = csv(stockText).map((r) => ({ on: Number(r[2]), min: Number(r[3]) }));
const lanesAt = (iso) => {
  const t = toDay(iso), n = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const c of C) { const d = c.expiry - t; const r = d < 0 ? 5 : d <= 7 ? 4 : d <= 15 ? 3 : d <= 30 ? 2 : d <= 60 ? 1 : 0; if (r) n[r]++; }
  return n;
};
const below = S.filter((s) => s.on < s.min).length, zero = S.filter((s) => s.on <= 0).length;

await test("first screen offers two drop zones, the sample and the privacy promise", async () => {
  assert(qa(".kit-drop").length === 2, "two drop zones");
  assert(qa(".kit-drop .kit-btn").some((b) => b.textContent.includes("ejemplo")), "sample button");
  assert(/no se sube a ningún servidor/.test(doc.body.textContent), "privacy line present");
  return "two drop zones + sample + privacy line";
});

await test("sample data: the totals, the lanes and the email subject match the files", async () => {
  qa(".kit-drop .kit-btn").find((b) => b.textContent.includes("ejemplo")).click();
  await waitFor(() => onReview(), "review shown");
  const n = lanesAt("2026-11-15");
  assert(kpi("Ya vencieron") === String(n[5]), `vencidos ${kpi("Ya vencieron")} vs ${n[5]}`);
  assert(kpi("Vencen en 30 días o menos") === String(n[4] + n[3] + n[2]), "30 days");
  assert(kpi("Vencen entre 31 y 60 días") === String(n[1]), "60 days");
  assert(kpi("Productos por debajo del mínimo") === String(below), `stock ${kpi("Productos por debajo del mínimo")} vs ${below}`);
  for (const r of [5, 4, 3, 2, 1]) assert(laneCount(r) === String(n[r]), `lane ${r}`);
  assert(q(".ex-mail-subject").textContent.includes(`Aviso: ${n[5]} vencidos, ${n[4] + n[3] + n[2] + n[1]} por vencer, ${below} por agotarse · 15 nov 2026`), q(".ex-mail-subject").textContent);
  return `${n[5]} vencidos, ${n[4] + n[3] + n[2]} en 30 días, ${n[1]} en 60, ${below} productos`;
});

await test("moving the date moves everything: other days show other lanes and a quieter or louder email", async () => {
  for (const iso of ["2026-12-01", "2027-01-20", "2026-10-01"]) {
    setValue(q(".ex-date"), iso);
    const n = lanesAt(iso);
    await waitFor(() => laneCount(5) === String(n[5]) && laneCount(4) === String(n[4]), `lanes for ${iso}`);
    for (const r of [3, 2, 1]) assert(laneCount(r) === String(n[r]), `${iso} lane ${r}: ${laneCount(r)} vs ${n[r]}`);
  }
  setValue(q(".ex-date"), "2026-11-15");
  await waitFor(() => laneCount(5) === "2", "back to the sample day");
  return "3 other days match the arithmetic";
});

await test("search and the filters narrow the lanes; the stock list opens up and puts what ran out first", async () => {
  setValue(q('input[type="search"]'), "fumigación", "input");
  await waitFor(() => qa(".ex-item").length > 0 && qa(".ex-item").every((i) => /fumigaci/i.test(i.textContent)), "search results");
  const found = qa(".ex-item").length;
  assert(found === C.filter((c) => /fumigaci/i.test(c.name)).length - C.filter((c) => /fumigaci/i.test(c.name) && c.expiry - toDay("2026-11-15") > 60).length, "only the fumigations that matter");
  setValue(q('input[type="search"]'), "", "input");
  await waitFor(() => laneCount(5) === "2" && qa(".ex-item").length >= 12, "search cleared");
  const rows = () => qa(".ex-stock tbody tr");
  assert(rows().length === 10, "ten shown at first");
  click(qa(".ex-more .kit-btn").find((b) => /Ver los/.test(b.textContent)));
  await waitFor(() => rows().length === below, `all ${below}`);
  assert(/Agotado/.test(rows()[0].textContent), "what ran out comes first");
  assert(rows().filter((r) => /Agotado/.test(r.textContent)).length === zero, "one ran out");
  return `${found} fumigations, ${below} products listed`;
});

await test("the saved page is one file: it opens by itself with the same lanes, moves the date, and cannot reach out", async () => {
  const html = await win.__app.buildCopy();
  assert(typeof html === "string" && html.length > 20000 && html.length < 400000, `html built (${html.length} bytes)`);
  assert(!/<script[^>]+src=/i.test(html) && !/<link[^>]+href=/i.test(html), "no external files referenced");
  assert(/connect-src 'none'/.test(html), "the page cannot make requests");
  const copy = document.getElementById("copy"); copy.style.display = "";
  copy.src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const cd = await waitFor(() => (copy.contentDocument && copy.contentDocument.readyState === "complete" && q(".ex-lanes", copy.contentDocument) ? copy.contentDocument : null), "copy rendered", 20000);
  const n = lanesAt("2026-11-15");
  assert(laneCount(5, cd) === String(n[5]) && laneCount(4, cd) === String(n[4]), "same lanes as the app");
  assert(kpi("Productos por debajo del mínimo", cd) === String(below), "same stock total");
  setValue(q(".ex-date", cd), "2027-01-20", "change");
  const m = lanesAt("2027-01-20");
  await waitFor(() => laneCount(5, cd) === String(m[5]), "copy follows the date");
  assert(!qa(".kit-btn", cd).some((b) => /Excel|Cambiar archivos|Guardar/.test(b.textContent)), "no buttons that need the app");
  let blocked = false; try { await copy.contentWindow.fetch("https://example.com/leak"); } catch { blocked = true; }
  assert(blocked, "the page could not make a request");
  copy.style.display = "none";
  return `${(html.length / 1024).toFixed(0)} KB, same lanes, follows the date, offline`;
});

await test("only the contracts file: the page works and asks for the stock file; a stock file in the wrong box is explained", async () => {
  reset();
  await win.__app.loadFile("contracts", csvFile("contratos.csv", contractsText));
  await waitFor(() => onReview(), "review from one file");
  assert(!q(".ex-stock"), "no stock section without a stock file");
  assert(/Falta el archivo de inventario/.test(doc.body.textContent), "asks for the other file");
  assert(laneCount(5) !== undefined, "lanes shown");
  await win.__app.loadFile("contracts", csvFile("inventario.csv", stockText));
  await waitFor(() => /parece ser de inventario/.test(doc.body.textContent), "wrong box message");
  await win.__app.loadFile("stock", csvFile("inventario.csv", stockText));
  await waitFor(() => q(".ex-stock"), "stock added afterwards");
  assert(kpi("Productos por debajo del mínimo") === String(below), "stock total after adding it");
  return "works with one file, explains the wrong box, takes the second file later";
});

await test("a small file with other column names works; unknown columns open the column screen and the user can finish", async () => {
  reset();
  await win.__app.loadFile("contracts", csvFile("raro.csv", "Documento,Vencimiento,Responsable\nSeguro de la bodega,20/11/2026,Ana\nPermiso de uso de suelo,05/01/2027,Beto\nLicencia vieja,01/10/2026,Cleo\n"));
  await waitFor(() => onReview(), "review from odd headers");
  await waitFor(() => /Seguro de la bodega/.test(doc.body.textContent), "contract shown");
  setValue(q(".ex-date"), "2026-11-15");
  await waitFor(() => laneCount(5) === "1", "one expired");
  reset();
  await win.__app.loadFile("contracts", csvFile("sin-nombres.csv", "colA,colB\nSeguro,20/11/2026\nPermiso,25/11/2026\n"));
  await waitFor(() => q("#map-name"), "column screen");
  const go = () => qa(".kit-btn").find((b) => b.textContent === "Continuar");
  assert(go().disabled, "Continuar starts disabled");
  setValue(q("#map-name"), "colA"); setValue(q("#map-expiry"), "colB");
  assert(!go().disabled, "Continuar enabled once name and date are chosen");
  go().click();
  await waitFor(() => onReview(), "review after mapping");
  assert(/Seguro/.test(doc.body.textContent) && /Permiso/.test(doc.body.textContent), "both contracts shown");
  return "Documento/Vencimiento/Responsable and colA/colB both work";
});

await test("a file with no valid rows and an unsupported file give clear messages", async () => {
  reset();
  await win.__app.loadFile("contracts", csvFile("vacio.csv", "Documento,Vencimiento\nSeguro,no es fecha\n,01/01/2027\n"));
  await waitFor(() => /No encontramos filas válidas/.test(doc.body.textContent), "no valid rows message");
  await win.__app.loadFile("contracts", new File([new Uint8Array([1, 2, 3])], "foto.png"));
  await waitFor(() => /no es compatible/.test(doc.body.textContent), "unsupported message");
  assert(q(".kit-banner.error"), "error banner styled");
  return q(".kit-banner.error").textContent;
});

await test("nothing leaves the browser", async () => {
  const external = win.performance.getEntriesByType("resource").map((e) => new URL(e.name).origin).filter((o) => o !== win.location.origin);
  assert(external.length === 0, `third-party requests made by the app: ${external.join(", ")}`);
  let fetchBlocked = false, imgBlocked = false;
  try { await win.fetch("https://example.com/leak?data=1"); } catch { fetchBlocked = true; }
  await new Promise((resolve) => { const i = new win.Image(); i.onerror = () => { imgBlocked = true; resolve(); }; i.onload = resolve; i.src = "https://example.com/beacon.png"; setTimeout(resolve, 2000); });
  assert(fetchBlocked && imgBlocked, "probes to a third-party site were not blocked");
  assert(violations.length >= 2, `CSP reports: ${violations.length}`);
  return `blocked: ${violations.slice(0, 2).join(" | ")}`;
});

await test("no script errors happened during the whole run", async () => {
  assert(errors.length === 0, errors.join(" | "));
  return "clean";
});

publish({ partial: false });
document.title = "DONE";
