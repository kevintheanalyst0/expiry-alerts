// The review page as one self-contained HTML file (it travels as the email attachment and is what "Guardar" downloads).
// Pure string building, so the browser and the server job use the very same code.
export function buildPageHtml({ contracts, stock, today, brand = "", source = "", assets }) {
  const data = JSON.stringify({ contracts, stock, today, brand, source }).replace(/</g, "\\u003c");
  const safe = (js) => js.replace(/<\/(script)/gi, "<\\/$1");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Qué vence${brand ? " · " + brand.replace(/[<>&"]/g, "") : ""}</title>
<style>${assets.css}</style></head>
<body class="kit"><div id="app"></div>
<script type="application/json" id="data">${data}</script>
<script>${safe(assets.viewer)}</script>
</body></html>`;
}
