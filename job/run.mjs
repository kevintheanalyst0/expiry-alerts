#!/usr/bin/env node
// The daily job. Dry run by default: the email is written to outbox/ as .eml and .html and nothing is sent.
//   node job/run.mjs                       check today (Mexico City) against the sample files, dry run
//   node job/run.mjs --today 2026-12-01    pretend it is that day
//   node job/run.mjs --simulate 120        replay 120 days from --today (or 2026-11-15) and print what would be sent each day
//   node job/run.mjs --live                really send, only to MAIL_TO_DEMO (see .env.example)
// Options: --contracts <file> --stock <file> --state <file> --outbox <dir> --brand <name> --no-attachment --allow-third-parties
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isoToDay, dayToISO } from "../kit/src/core/index.js";
import { todayDay } from "../src/clock.js";
import { runJob, simulate } from "../src/job.js";
import { loadContracts, loadStock, loadState, saveState } from "../src/files.js";
import { sendMail } from "../src/smtp.js";
import { buildPageHtml } from "../app/page-file.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback; };
const flag = (name) => args.includes(`--${name}`);

// .env (git-ignored) and the environment: the credentials never live in code
const env = { ...process.env };
const envFile = join(ROOT, ".env");
if (existsSync(envFile)) for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }

const contractsPath = resolve(ROOT, opt("contracts", "data/contratos-ejemplo.csv"));
const stockPath = resolve(ROOT, opt("stock", "data/inventario-ejemplo.csv"));
const statePath = resolve(ROOT, opt("state", "state.json"));
const outbox = resolve(ROOT, opt("outbox", "outbox"));
const brand = opt("brand", env.MAIL_BRAND || "");
const timeZone = env.TIME_ZONE || "America/Mexico_City";
const live = flag("live");

const demo = (env.MAIL_TO_DEMO || "").split(/[;,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
const recipients = (env.MAIL_TO || env.MAIL_TO_DEMO || "demo@example.com").split(/[;,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
const from = { name: env.MAIL_FROM_NAME || "Avisos", address: env.SMTP_USER || "avisos@example.com" };
if (live) {
  if (!env.SMTP_USER || !env.SMTP_APP_PASSWORD) { console.error("Falta SMTP_USER o SMTP_APP_PASSWORD en .env: no se puede mandar el correo."); process.exit(2); }
  if (!flag("allow-third-parties") && recipients.some((r) => !demo.includes(r))) { console.error(`Por seguridad, un envío real solo puede ir a las direcciones de MAIL_TO_DEMO (${demo.join(", ") || "ninguna"}).`); process.exit(2); }
}

const contracts = loadContracts(contractsPath), stock = loadStock(stockPath);
const asset = (p) => readFileSync(join(ROOT, p), "utf8");
const makeAttachment = flag("no-attachment") ? null : (assessed, today) => ({
  filename: `que-vence-${dayToISO(today)}.html`, contentType: "text/html; charset=utf-8",
  content: buildPageHtml({ contracts: contracts.rows, stock: stock.rows, today, brand, assets: { css: [asset("kit/src/styles/tokens.css"), asset("kit/src/styles/kit.css"), asset("app/expiry.css")].join("\n"), viewer: asset("app/viewer.bundle.js") } }),
});

// where a message goes: a file in a dry run, SMTP when live
const dryOut = async ({ raw, subject, html }) => {
  mkdirSync(outbox, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-"), slug = subject.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 50);
  writeFileSync(join(outbox, `${stamp}-${slug}.eml`), raw); writeFileSync(join(outbox, `${stamp}-${slug}.html`), html);
};
const liveOut = ({ raw, to, from: addr }) => sendMail({ host: env.SMTP_HOST || "smtp.gmail.com", port: Number(env.SMTP_PORT || 587), secure: env.SMTP_SECURE || (Number(env.SMTP_PORT) === 465 ? "tls" : "starttls"), user: env.SMTP_USER, pass: env.SMTP_APP_PASSWORD, from: addr, to, raw });

try {
  const startToday = opt("today") ? isoToDay(opt("today")) : todayDay(new Date(), timeZone);
  if (opt("simulate")) {
    const days = Number(opt("simulate"));
    const sim = await simulate({ contracts: contracts.rows, stock: stock.rows, start: opt("today") ? startToday : isoToDay("2026-11-15"), days, from, to: recipients, brand, send: async () => {} });
    for (const t of sim.timeline) console.log(`${dayToISO(t.today)}  ${String(t.fire.length).padStart(2)} avisos  ${t.subject}`);
    console.log(`\n${sim.timeline.length} correos y ${sim.timeline.reduce((n, t) => n + t.fire.length, 0)} avisos en ${days} días.`);
  } else {
    const state = loadState(statePath);
    const r = await runJob({ contracts: contracts.rows, stock: stock.rows, state, today: startToday, from, to: recipients, brand, makeAttachment, send: live ? liveOut : dryOut });
    if (!r.sent) console.log(`${dayToISO(startToday)}: sin avisos nuevos, no se mandó correo.`);
    else console.log(`${dayToISO(startToday)}: ${r.fire.length} avisos nuevos. ${live ? "Correo enviado a" : "Correo guardado en outbox/ (prueba, no se mandó) para"} ${recipients.join(", ")}.\n  Asunto: ${r.email.subject}`);
    saveState(statePath, r.state);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
