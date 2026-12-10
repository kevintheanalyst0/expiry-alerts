import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isoToDay, dayToISO } from "../kit/src/core/index.js";
import { autoMapContracts, autoMapStock, mappingIsValid, CONTRACT_FIELDS, STOCK_FIELDS, sniff, assess, decide, summarize, contractRank, stockRank, todayDay, prepareContracts, prepareStock } from "../src/index.js";
import { simulate } from "../src/job.js";
import { loadContracts, loadStock, loadState, saveState } from "../src/files.js";

const day = isoToDay;
const data = (f) => new URL(`../data/${f}`, import.meta.url).pathname;
const contracts = loadContracts(data("contratos-ejemplo.csv")), stock = loadStock(data("inventario-ejemplo.csv"));
const expected = JSON.parse(readFileSync(new URL("./fixtures/expected-fires.json", import.meta.url), "utf8"));
const ID = (c) => c.id;
const fire = { from: { name: "x", address: "x@example.com" }, to: ["y@example.com"] };

test("the sample files load completely and are recognised by their headers", () => {
  assert.equal(contracts.rows.length, 26); assert.equal(contracts.dropped, 0);
  assert.equal(stock.rows.length, 240); assert.equal(stock.dropped, 0);
  const t = (f) => readFileSync(data(f), "utf8").replace(/^﻿/, "").split("\n")[0].split(",");
  assert.equal(sniff(t("contratos-ejemplo.csv")), "contracts");
  assert.equal(sniff(t("inventario-ejemplo.csv")), "stock");
  assert.ok(mappingIsValid(CONTRACT_FIELDS, autoMapContracts(t("contratos-ejemplo.csv")).mapping));
  assert.ok(mappingIsValid(STOCK_FIELDS, autoMapStock(t("inventario-ejemplo.csv")).mapping));
});

test("level edges: 61/60, 31/30, 16/15, 8/7 days, today, one day past", () => {
  for (const [d, r] of [[400, 0], [61, 0], [60, 1], [31, 1], [30, 2], [16, 2], [15, 3], [8, 3], [7, 4], [1, 4], [0, 4], [-1, 5], [-90, 5]]) assert.equal(contractRank(d), r, `${d} days`);
  for (const [on, min, r] of [[10, 5, 0], [5, 5, 0], [4, 5, 1], [1, 5, 1], [0, 5, 2], [-3, 5, 2]]) assert.equal(stockRank(on, min), r, `${on}/${min}`);
});

test("replaying 150 days gives exactly the warnings an independent Python replay predicts, each one once", async () => {
  const sim = await simulate({ contracts: contracts.rows, stock: stock.rows, start: day(expected.start), days: expected.days, ...fire });
  const got = {};
  for (const t of sim.timeline) { const c = t.fire.filter((i) => i.kind_ === "contract").map((i) => `${i.id}:${({ 5: "expired", 4: "d7", 3: "d15", 2: "d30", 1: "d60" })[i.rank]}`); if (c.length) got[dayToISO(t.today)] = c.sort(); }
  const want = Object.fromEntries(Object.entries(expected.contracts).map(([k, v]) => [k, [...v].sort()]));
  assert.deepEqual(got, want);
  const all = Object.values(got).flat();
  assert.equal(new Set(all).size, all.length, "no warning is repeated");
  const first = sim.timeline[0];
  assert.equal(dayToISO(first.today), expected.start);
  assert.equal(first.fire.filter((i) => i.kind_ === "stock" && i.rank === 1).length, expected.stock.low);
  assert.equal(first.fire.filter((i) => i.kind_ === "stock" && i.rank === 2).length, expected.stock.out);
  assert.equal(sim.timeline.slice(1).flatMap((t) => t.fire).filter((i) => i.kind_ === "stock").length, 0, "stock does not warn again while it stays low");
});

test("a server that was off for weeks sends only the current level, not every level it missed", () => {
  const c = [{ key: "a", id: "A", name: "Seguro", kind: "", owner: "", expiry: day("2027-01-31"), cost: 0 }];
  let r = decide(null, assess({ contracts: c, today: day("2026-11-20") }), day("2026-11-20")); assert.equal(r.fire.length, 0);
  r = decide(r.state, assess({ contracts: c, today: day("2027-01-20") }), day("2027-01-20"));   // 11 days left: from "nothing" straight to 15
  assert.deepEqual(r.fire.map((i) => i.rank), [3]);
  r = decide(r.state, assess({ contracts: c, today: day("2027-02-10") }), day("2027-02-10"));   // 10 days past
  assert.deepEqual(r.fire.map((i) => i.rank), [5]);
  r = decide(r.state, assess({ contracts: c, today: day("2027-02-11") }), day("2027-02-11")); assert.equal(r.fire.length, 0);
});

test("renewing a contract starts its warnings from zero; a renewal far away stays quiet", () => {
  const mk = (expiry) => [{ key: "a", id: "A", name: "Seguro", kind: "", owner: "", expiry: day(expiry), cost: 0 }];
  let r = decide(null, assess({ contracts: mk("2026-12-01"), today: day("2026-11-25") }), day("2026-11-25")); assert.deepEqual(r.fire.map((i) => i.rank), [4]);
  r = decide(r.state, assess({ contracts: mk("2027-12-01"), today: day("2026-11-26") }), day("2026-11-26")); assert.equal(r.fire.length, 0, "renewed for a year: nothing to say");
  assert.deepEqual(r.state.items, {}, "forgotten until it matters again");
  r = decide(r.state, assess({ contracts: mk("2026-12-20"), today: day("2026-11-27") }), day("2026-11-27")); assert.deepEqual(r.fire.map((i) => i.rank), [2], "a short renewal warns at its own level");
});

test("stock warns when it drops, again when it runs out, and again after it recovered and dropped", () => {
  const s = (onHand) => [{ key: "x", product: "Arroz", branch: "Centro", onHand, min: 10, cost: 0 }];
  const step = (state, onHand, d) => decide(state, assess({ stock: s(onHand), today: d }), d);
  let r = step(null, 20, 1); assert.equal(r.fire.length, 0);
  r = step(r.state, 8, 2); assert.deepEqual(r.fire.map((i) => i.rank), [1]);
  r = step(r.state, 6, 3); assert.equal(r.fire.length, 0, "still low: quiet");
  r = step(r.state, 0, 4); assert.deepEqual(r.fire.map((i) => i.rank), [2]);
  r = step(r.state, 3, 5); assert.equal(r.fire.length, 0, "a little restocked, still low: quiet");
  r = step(r.state, 0, 6); assert.deepEqual(r.fire.map((i) => i.rank), [2], "ran out again: warns again");
  r = step(r.state, 30, 7); assert.equal(r.fire.length, 0); assert.deepEqual(r.state.items, {});
  r = step(r.state, 9, 8); assert.deepEqual(r.fire.map((i) => i.rank), [1], "recovered and dropped again: warns again");
});

test("totals for the page and the footer", () => {
  const s = summarize(assess({ contracts: contracts.rows, stock: stock.rows, today: day("2026-11-15") }));
  assert.deepEqual([s.expired, s.d7, s.d15, s.d30, s.d60], [2, 3, 2, 2, 3]);
  assert.equal(s.within30, 9);
  assert.equal(s.out, 1); assert.equal(s.low, 28);
  assert.equal(s.monthlyCostWithin30, 1200 + 9500 + 0 + 4800 + 2500 + 2500 + 0);   // K003..K009 (not the two expired)
});

test("'today' is the date in Mexico City, not the date of the server", () => {
  assert.equal(todayDay(new Date("2026-11-16T03:30:00Z")), day("2026-11-15"), "9:30 p. m. in Morelia is still the 15th");
  assert.equal(todayDay(new Date("2026-11-16T07:00:00Z")), day("2026-11-16"));
  assert.equal(todayDay(new Date("2026-11-16T05:59:00Z")), day("2026-11-15"));
  assert.equal(todayDay(new Date("2026-11-16T06:00:00Z")), day("2026-11-16"));
});

test("the memory of past warnings: missing means first run, unreadable stops the job, writes are whole", () => {
  const dir = mkdtempSync(join(tmpdir(), "state-")), path = join(dir, "state.json");
  assert.equal(loadState(path), null);
  saveState(path, { version: 1, lastRun: "2026-11-15", items: { "contract:K001": { rank: 5, expiry: 1 } } });
  assert.deepEqual(loadState(path).items["contract:K001"], { rank: 5, expiry: 1 });
  assert.ok(!existsSync(`${path}.tmp`), "no half-written leftovers");
  writeFileSync(path, "{ this is not json");
  assert.throws(() => loadState(path), /No se pudo leer el archivo de avisos ya enviados/);
  writeFileSync(path, JSON.stringify({ nope: 1 }));
  assert.throws(() => loadState(path), /No se pudo leer/);
});

test("odd headers, repeated names and bad rows are handled; other column names work", () => {
  const a = autoMapContracts(["Documento", "Fecha de vencimiento", "Responsable", "Importe mensual"]);
  assert.equal(a.missingRequired.length, 0); assert.equal(a.mapping.cost, "Importe mensual");
  const b = autoMapStock(["Artículo", "Almacén", "Stock", "Stock mínimo"]);
  assert.equal(b.missingRequired.length, 0);
  const recs = [{ n: "Seguro", v: "15/12/2026", o: "Ana" }, { n: "Seguro", v: "20/12/2026", o: "Ana" }, { n: "", v: "01/01/2027", o: "x" }, { n: "Permiso", v: "no es fecha", o: "x" }];
  const r = prepareContracts(recs, { name: "n", expiry: "v", owner: "o" });
  assert.equal(r.rows.length, 2); assert.equal(r.dropped, 2);
  assert.notEqual(r.rows[0].key, r.rows[1].key, "two rows with the same name keep separate memories");
  const s = prepareStock([{ p: "Lápiz", a: "10", m: "5" }, { p: "Goma", a: "x", m: "5" }, { p: "", a: "1", m: "1" }], { product: "p", onHand: "a", min: "m" });
  assert.equal(s.rows.length, 1); assert.equal(s.dropped, 2);
  assert.deepEqual(autoMapContracts(["Producto", "Existencia"]).missingRequired.length > 0, true);
});
