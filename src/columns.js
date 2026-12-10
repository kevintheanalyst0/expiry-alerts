// Which columns the app understands in a contracts file and in a stock file, and how to recognise them by header name.
import { matchColumns } from "../kit/src/core/index.js";

export const CONTRACT_FIELDS = [
  { key: "name", label: "Contrato o documento", required: true, aliases: ["con quien", "proveedor", "contrato", "documento", "descripcion", "nombre", "concepto", "counterparty", "empresa", "aseguradora", "permiso"] },
  { key: "expiry", label: "Fecha de vencimiento", required: true, aliases: ["vence", "vencimiento", "fecha de vencimiento", "fecha de termino", "termino", "fin", "caducidad", "fecha de caducidad", "expiry_date", "expiry", "vigencia hasta", "fecha limite"] },
  { key: "kind", label: "Tipo", aliases: ["tipo", "categoria", "clase", "kind", "tipo de documento"] },
  { key: "owner", label: "Responsable", aliases: ["encargado", "dueno", "responsable de renovar", "owner", "a cargo de", "area"] },
  { key: "cost", label: "Costo mensual", aliases: ["costo", "importe mensual", "pago mensual", "monthly_cost", "mensualidad", "costo al mes"] },
  { key: "id", label: "Clave", aliases: ["folio", "no. de contrato", "numero de contrato", "id", "contract_id", "codigo"] },
];

export const STOCK_FIELDS = [
  { key: "product", label: "Producto", required: true, aliases: ["articulo", "descripcion", "nombre", "product", "product_name", "item", "sku"] },
  { key: "onHand", label: "Existencia", required: true, aliases: ["inventario", "stock", "cantidad", "on_hand", "existencias", "disponible", "en almacen"] },
  { key: "min", label: "Mínimo", required: true, aliases: ["minimo", "stock minimo", "punto de reorden", "reorder_point", "inventario minimo", "nivel minimo", "reorden"] },
  { key: "branch", label: "Sucursal", aliases: ["almacen", "tienda", "branch", "bodega", "plaza", "ubicacion"] },
  { key: "cost", label: "Costo unitario", aliases: ["costo", "unit_cost", "precio de costo"] },
];

function autoMapFor(fields, headers) {
  const { mapping } = matchColumns(headers, fields);
  return { mapping, missingRequired: fields.filter((f) => f.required && !mapping[f.key]).map((f) => f.label) };
}
export const autoMapContracts = (headers) => autoMapFor(CONTRACT_FIELDS, headers);
export const autoMapStock = (headers) => autoMapFor(STOCK_FIELDS, headers);

/** Valid when every required field has a column and no header is used twice. */
export function mappingIsValid(fields, mapping) {
  const used = Object.values(mapping).filter(Boolean);
  return fields.filter((f) => f.required).every((f) => mapping[f.key]) && new Set(used).size === used.length;
}

/** Which kind of file is this? "contracts", "stock", or null when it is neither (or ambiguous). */
export function sniff(headers) {
  const c = autoMapContracts(headers).missingRequired.length === 0, s = autoMapStock(headers).missingRequired.length === 0;
  return c && !s ? "contracts" : s && !c ? "stock" : null;
}
