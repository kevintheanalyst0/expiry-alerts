// Entry of the saved single-file page (bundled into app/viewer.bundle.js by tools/build-viewer.mjs).
import { renderReview } from "./review.js";
const d = JSON.parse(document.getElementById("data").textContent);
renderReview(document.getElementById("app"), { contracts: d.contracts, stock: d.stock, today: d.today, brand: d.brand, source: d.source, mode: "viewer" });
