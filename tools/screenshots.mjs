// Screenshots of every screen at phone and desktop width (design review and demo assets), plus the email as it is written.
import { mkdirSync, copyFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { startServer } from "../kit/tools/serve.mjs";
import { shot, freshProfile } from "../kit/tools/browse.mjs";

const out = new URL("../demo/screenshots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const profile = freshProfile();
const server = await startServer(4198);
const base = "http://127.0.0.1:4198/index.html";
const frame = (url, w, h) => `http://127.0.0.1:4198/kit/tools/device.html?w=${w}&h=${h}&src=${encodeURIComponent(url)}`;
const views = [
  { name: "01-inicio", url: base },
  { name: "02-que-vence", url: `${base}?sample` },
  { name: "03-columnas", url: `${base}?mapping` },
];
const sizes = [{ tag: "desktop", width: 1280, height: 1000, scale: 1 }, { tag: "mobile", width: 390, height: 844, scale: 2 }];
for (const v of views) for (const s of sizes) {
  const mobile = s.tag === "mobile";
  await shot({ url: mobile ? frame(v.url, s.width, s.height) : v.url, outFile: join(out, `${v.name}-${s.tag}.png`), width: mobile ? 500 : s.width, height: s.height, scale: s.scale, profile });
  console.log("shot", `${v.name}-${s.tag}.png`);
}
// the email: run the job (dry run) and photograph the .html it wrote
const tmp = mkdtempSync(join(tmpdir(), "mail-"));
spawnSync("node", ["job/run.mjs", "--today", "2026-11-15", "--state", join(tmp, "s.json"), "--outbox", tmp, "--brand", "Cuadra"], { cwd: new URL("../", import.meta.url).pathname });
const html = readdirSync(tmp).find((f) => f.endsWith(".html"));
mkdirSync(new URL("../demo/", import.meta.url).pathname, { recursive: true });
copyFileSync(join(tmp, html), new URL("../demo/correo-ejemplo.html", import.meta.url).pathname);
copyFileSync(join(tmp, readdirSync(tmp).find((f) => f.endsWith(".eml"))), new URL("../demo/correo-ejemplo.eml", import.meta.url).pathname);
await shot({ url: `http://127.0.0.1:4198/demo/correo-ejemplo.html`, outFile: join(out, "04-correo-desktop.png"), width: 760, height: 1250, scale: 1, profile });
console.log("shot 04-correo-desktop.png");
rmSync(tmp, { recursive: true, force: true });
(await server)?.close?.();
