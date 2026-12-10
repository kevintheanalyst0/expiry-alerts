// From raw records (keyed by the client's headers) to clean contract and stock rows, plus data-quality counts.
import { parseDate, parseNumber } from "../kit/src/core/index.js";

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

/**
 * Rows: {key, id, name, kind, owner, expiry (day number), cost}. The key identifies the contract across renewals, so it
 * never includes the date: the clave when there is one, otherwise name + type + owner (made unique when it repeats).
 * Rows without a name or a valid expiry date are dropped and counted.
 */
export function prepareContracts(records, mapping) {
  const rows = [], seen = new Map();
  let dropped = 0;
  for (const rec of records) {
    const name = text(rec[mapping.name]), expiry = parseDate(rec[mapping.expiry]);
    if (!name || expiry === null) { dropped++; continue; }
    const id = mapping.id ? text(rec[mapping.id]) : "";
    const kind = mapping.kind ? text(rec[mapping.kind]) : "", owner = mapping.owner ? text(rec[mapping.owner]) : "";
    let key = id || [name, kind, owner].join("|").toLowerCase();
    const n = (seen.get(key) || 0) + 1; seen.set(key, n);
    if (n > 1) key = `${key}#${n}`;
    const cost = mapping.cost ? parseNumber(rec[mapping.cost]) : null;
    rows.push({ key, id, name, kind, owner, expiry, cost: cost === null ? 0 : cost });
  }
  return { rows, dropped };
}

/** Rows: {key, product, branch, onHand, min, cost}. Rows without a product, a quantity or a minimum are dropped and counted. */
export function prepareStock(records, mapping) {
  const rows = [], seen = new Map();
  let dropped = 0;
  for (const rec of records) {
    const product = text(rec[mapping.product]), onHand = parseNumber(rec[mapping.onHand]), min = parseNumber(rec[mapping.min]);
    if (!product || onHand === null || min === null) { dropped++; continue; }
    const branch = mapping.branch ? text(rec[mapping.branch]) : "";
    let key = [branch, product].join("|").toLowerCase();
    const n = (seen.get(key) || 0) + 1; seen.set(key, n);
    if (n > 1) key = `${key}#${n}`;
    const cost = mapping.cost ? parseNumber(rec[mapping.cost]) : null;
    rows.push({ key, product, branch, onHand, min, cost: cost === null ? 0 : cost });
  }
  return { rows, dropped };
}
