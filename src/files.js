// Reading the client's files on the server (Node): CSV, or Excel through the vendored SheetJS.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { parseBuffer, toRecords } from "../kit/src/core/index.js";
import { autoMapContracts, autoMapStock } from "./columns.js";
import { prepareContracts, prepareStock } from "./prepare.js";

const require = createRequire(import.meta.url);
let XLSX = null;
const sheetjs = () => (XLSX ||= require("../kit/vendor/sheetjs/xlsx.full.min.js"));

function table(path, pick) {
  const parsed = parseBuffer(new Uint8Array(readFileSync(path)), path, /\.(xlsx|xls|xlsm)$/i.test(path) ? { XLSX: sheetjs() } : {});
  return [...parsed.tables].sort((a, b) => pick(a.headers).missingRequired.length - pick(b.headers).missingRequired.length)[0];
}

/** Returns {rows, dropped}; throws a message the owner can understand if the columns are missing. */
export function loadContracts(path) {
  const t = table(path, autoMapContracts), { mapping, missingRequired } = autoMapContracts(t.headers);
  if (missingRequired.length) throw new Error(`Al archivo de contratos (${path}) le faltan estas columnas: ${missingRequired.join(", ")}.`);
  return prepareContracts(toRecords(t), mapping);
}
export function loadStock(path) {
  const t = table(path, autoMapStock), { mapping, missingRequired } = autoMapStock(t.headers);
  if (missingRequired.length) throw new Error(`Al archivo de inventario (${path}) le faltan estas columnas: ${missingRequired.join(", ")}.`);
  return prepareStock(toRecords(t), mapping);
}

/** The memory of what was already warned about. A missing file is a first run; an unreadable one stops the job (never re-send everything silently). */
export function loadState(path) {
  if (!existsSync(path)) return null;
  try {
    const s = JSON.parse(readFileSync(path, "utf8"));
    if (!s || typeof s !== "object" || typeof s.items !== "object") throw new Error("shape");
    return s;
  } catch {
    throw new Error(`No se pudo leer el archivo de avisos ya enviados (${path}). Revísalo o muévelo a otro lado: si se borra sin cuidado, se volverían a mandar todos los avisos.`);
  }
}
/** Written to a temporary file and renamed, so a crash never leaves half a file. */
export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(state, null, 1));
  renameSync(`${path}.tmp`, path);
}
