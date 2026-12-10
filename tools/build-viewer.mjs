// Bundles app/viewer.js into one classic script, app/viewer.bundle.js, which the saved page and the email attachment carry.
// Re-run after changing anything the page uses (`npm test` does it for you).
import { build } from "esbuild";
import { statSync } from "node:fs";
await build({ entryPoints: ["app/viewer.js"], bundle: true, minify: true, format: "iife", target: "es2020", outfile: "app/viewer.bundle.js", legalComments: "none", logLevel: "warning" });
console.log(`app/viewer.bundle.js ${(statSync("app/viewer.bundle.js").size / 1024).toFixed(0)} KB`);
