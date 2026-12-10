// Builds the two files a business would really keep, from the single source of sample data in ../common:
//   data/contratos-ejemplo.csv   (contracts, permits, policies and licences with their expiry date)
//   data/inventario-ejemplo.csv  (stock on hand against its minimum)
// The sample's "today" is 2026-11-15, the last day of the sample sales.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseBuffer, toRecords, toCsv } from "../kit/src/core/index.js";

const SRC = fileURLToPath(new URL("../../common/data/sample/", import.meta.url));
const OUT = fileURLToPath(new URL("../data/", import.meta.url));
const load = (f) => toRecords(parseBuffer(readFileSync(SRC + f), f).tables[0]);
const by = (rows, key) => new Map(rows.map((r) => [r[key], r]));
const P = by(load("products.csv"), "product_id"), B = by(load("branches.csv"), "branch_id");
const cols = (rows) => Object.keys(rows[0]).map((k) => ({ key: k, label: k }));

const contracts = load("contracts.csv").map((c) => ({
  Clave: c.contract_id, Tipo: c.kind, "Con quién": c.counterparty, Responsable: c.owner, Inicio: c.start_date, Vence: c.expiry_date, "Costo mensual": Number(c.monthly_cost),
}));
const stock = load("inventory.csv").map((r) => ({
  Sucursal: B.get(r.branch_id).branch_name, Producto: P.get(r.product_id).product_name, Existencia: Number(r.on_hand), Mínimo: Number(r.reorder_point), "Costo unitario": Number(r.unit_cost), "Último movimiento": r.last_movement,
}));
mkdirSync(OUT, { recursive: true });
writeFileSync(OUT + "contratos-ejemplo.csv", toCsv(cols(contracts), contracts));
writeFileSync(OUT + "inventario-ejemplo.csv", toCsv(cols(stock), stock));
console.log(`contratos-ejemplo.csv: ${contracts.length}; inventario-ejemplo.csv: ${stock.length}`);
