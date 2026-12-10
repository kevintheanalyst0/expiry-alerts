import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, readdirSync, existsSync } from "node:fs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isoToDay } from "../kit/src/core/index.js";
import { assess, decide, summarize } from "../src/warnings.js";
import { buildEmail, subjectFor, describe } from "../src/email.js";
import { buildMime, encodeHeader } from "../src/mime.js";
import { sendMail } from "../src/smtp.js";
import { runJob } from "../src/job.js";
import { loadContracts, loadStock } from "../src/files.js";
import { buildPageHtml } from "../app/page-file.js";
import { fakeSmtp, makeCert } from "./helpers.js";

const day = isoToDay;
const data = (f) => new URL(`../data/${f}`, import.meta.url).pathname;
const ROOT = new URL("../", import.meta.url).pathname;
const contracts = loadContracts(data("contratos-ejemplo.csv")).rows, stock = loadStock(data("inventario-ejemplo.csv")).rows;
const TODAY = day("2026-11-15");
const from = { name: "Avisos Cuadra", address: "avisos@example.com" };
const first = () => { const a = assess({ contracts, stock, today: TODAY }); return { a, ...decide(null, a, TODAY), summary: summarize(a) }; };
const decodeParts = (raw) => [...raw.matchAll(/Content-Type: ([^;\r\n]+)[^\r\n]*\r\nContent-Transfer-Encoding: base64\r\n(?:Content-Disposition:[^\r\n]*\r\n)?\r\n([A-Za-z0-9+/=\r\n]+?)\r\n(?:--|\r\n)/g)].map((m) => ({ type: m[1], body: Buffer.from(m[2].replace(/\s+/g, ""), "base64").toString("utf8") }));

test("the first email lists everything due, in plain Spanish, most urgent first, with a subject that says what is in it", () => {
  const { fire, summary } = first();
  const mail = buildEmail({ fire, summary, today: TODAY, firstRun: true, attachmentName: "que-vence.html" });
  assert.equal(mail.subject, "Aviso: 2 vencidos, 10 por vencer, 29 por agotarse · 15 nov 2026");
  assert.match(mail.text, /^Este es tu primer aviso/);
  assert.deepEqual(mail.sections.map((s) => s.id), ["expired", "d7", "d15", "d30", "d60", "out", "low"]);
  assert.match(mail.text, /Seguro · Protección Total: 10 nov 2026 \(venció hace 5 días\) · responsable: María Romero Navarro · \$9,500 al mes/);
  assert.match(mail.text, /Permiso · Protección Civil municipal: 15 nov 2026 \(vence hoy\)/);
  assert.match(mail.text, /ya no queda nada \(el mínimo es/);
  assert.match(mail.text, /quedan \d+ y el mínimo es \d+ \(faltan \d+\)/);
  assert.match(mail.text, /Cada cosa se avisa una sola vez/);
  assert.match(mail.text, /archivo adjunto \(que-vence\.html\)/);
  assert.ok(mail.text.indexOf("YA VENCIERON") < mail.text.indexOf("SE AGOTARON"));
  for (const jargon of [/smtp/i, /cron/i, /dry.?run/i, /\bAPI\b/, /servidor/i, /backend/i, /\bjson\b/i]) assert.ok(!jargon.test(mail.text), `no jargon: ${jargon}`);
  assert.ok(!/#[0-9a-f]*(7c3aed|8b5cf6|6d28d9|a855f7)/i.test(mail.html), "no violet");
});

test("later emails say they are only what is new; singular and plural read right; nothing breaks on odd text", () => {
  const one = [{ ...assess({ contracts: [{ key: "a", id: "A", name: "Seguro <b>&", kind: "Póliza", owner: 'Ana "la jefa"', expiry: day("2026-11-16"), cost: 0 }], today: TODAY }).contracts[0] }];
  const mail = buildEmail({ fire: one, summary: summarize({ contracts: one, stock: [] }), today: TODAY, firstRun: false });
  assert.match(mail.text, /^Esto es lo nuevo desde el último aviso/);
  assert.equal(mail.subject, "Aviso: 1 por vencer · 15 nov 2026");
  assert.match(mail.text, /faltan 1 día\)/);
  assert.ok(mail.html.includes("Seguro &lt;b&gt;&amp;") && !mail.html.includes("<b>&"), "html is escaped");
  assert.equal(describe({ kind_: "contract", name: "X", kind: "", owner: "", cost: 0, expiry: TODAY, days: -1 }).detail, "15 nov 2026 (venció hace 1 día)");
  assert.equal(subjectFor([{ kind_: "stock", rank: 1 }], TODAY), "Aviso: 1 por agotarse · 15 nov 2026");
});

test("the raw message: headers with accents are encoded, parts and the attachment survive the round trip, lines end in CRLF", () => {
  const raw = buildMime({ from, to: ["kevin@example.com", "otra@example.com"], subject: "Aviso: 2 vencidos · cuarenta días con acentos áéíóú ñ", text: "Hola ñandú\n.punto al inicio", html: "<p>Hola</p>", attachments: [{ filename: "qué-vence.html", content: "<html>áé</html>", contentType: "text/html; charset=utf-8" }], date: new Date("2026-11-15T12:00:00Z") });
  assert.ok(!/(^|[^\r])\n/.test(raw), "only CRLF line ends");
  assert.match(raw, /^Date: Sun, 15 Nov 2026 12:00:00 \+0000/);
  assert.match(raw, /Subject: =\?UTF-8\?B\?/);
  assert.match(raw, /To: kevin@example\.com, otra@example\.com/);
  assert.equal(encodeHeader("simple"), "simple");
  const encoded = [...raw.match(/Subject:[\s\S]*?\r\nMessage-ID/)[0].matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], "base64").toString()).join("");
  assert.equal(encoded, "Aviso: 2 vencidos · cuarenta días con acentos áéíóú ñ");
  assert.ok(raw.split("\r\n").every((l) => l.length <= 998), "no overlong lines");
  const parts = decodeParts(raw);
  assert.equal(parts.find((p) => p.type === "text/plain").body, "Hola ñandú\n.punto al inicio");
  assert.equal(parts.find((p) => p.type === "text/html").body, "<p>Hola</p>");
  assert.equal(parts.find((p) => p.type.startsWith("text/html") && p.body.includes("<html>")).body, "<html>áé</html>");
  assert.match(raw, /Content-Disposition: attachment; filename="=\?UTF-8\?B\?/);
});

test("SMTP: logs in, sends to every recipient, and a line that starts with a dot arrives intact", async () => {
  const smtp = await fakeSmtp({ user: "avisos@example.com", pass: "app-pass" });
  try {
    const raw = buildMime({ from, to: ["a@example.com", "b@example.com"], subject: "Prueba", text: "uno\n.dos", html: "<p>x</p>" });
    const r = await sendMail({ host: "127.0.0.1", port: smtp.port, secure: "none", user: "avisos@example.com", pass: "app-pass", from: "avisos@example.com", to: ["a@example.com", "b@example.com"], raw });
    assert.deepEqual(r.accepted, ["a@example.com", "b@example.com"]);
    assert.equal(smtp.log.authed, true);
    assert.deepEqual(smtp.log.commands.filter((c) => /^(MAIL|RCPT)/.test(c)), ["MAIL FROM:<avisos@example.com>", "RCPT TO:<a@example.com>", "RCPT TO:<b@example.com>"]);
    assert.ok(!smtp.log.commands.join("|").includes("app-pass"), "the password is never in a log line");
    assert.equal(smtp.log.messages.length, 1);
    assert.equal(smtp.log.messages[0].replace(/\r\n$/, ""), raw.replace(/\r\n$/, ""), "the message arrives byte for byte");
  } finally { smtp.close(); }
});

test("SMTP over STARTTLS works (a throw-away certificate stands in for the mail provider)", async () => {
  const smtp = await fakeSmtp({ user: "u", pass: "p", starttls: makeCert() });
  try {
    const raw = buildMime({ from, to: ["a@example.com"], subject: "Cifrado", text: "t", html: "<p>h</p>" });
    await sendMail({ host: "127.0.0.1", port: smtp.port, secure: "starttls", user: "u", pass: "p", from: "u@example.com", to: ["a@example.com"], raw, rejectUnauthorized: false });
    assert.equal(smtp.log.tls, true); assert.equal(smtp.log.authed, true); assert.equal(smtp.log.messages.length, 1);
    assert.ok(smtp.log.commands.indexOf("STARTTLS") < smtp.log.commands.indexOf("AUTH ***"), "the login only happens after the encryption starts");
  } finally { smtp.close(); }
});

test("SMTP failures come back as clear messages: wrong password, a rejected address, a server that never answers", async () => {
  const smtp = await fakeSmtp({ user: "u", pass: "p", rejectRcpt: "mal@" });
  try {
    const base = { host: "127.0.0.1", port: smtp.port, secure: "none", from: "u@example.com", raw: "Subject: x\r\n\r\nx\r\n" };
    await assert.rejects(sendMail({ ...base, user: "u", pass: "otra", to: ["a@example.com"] }), /usuario o la contraseña de aplicación \(535\)/);
    await assert.rejects(sendMail({ ...base, user: "u", pass: "p", to: ["mal@example.com"] }), /destinatario mal@example\.com \(550\)/);
  } finally { smtp.close(); }
  const quiet = await fakeSmtp({ silent: true });
  try { await assert.rejects(sendMail({ host: "127.0.0.1", port: quiet.port, secure: "none", from: "a@b.c", to: ["x@y.z"], raw: "x", timeoutMs: 400 }), /tardó demasiado|cerró/); } finally { quiet.close(); }
});

test("the job: first run sends one email, a second run the same day sends nothing, and a failed send leaves the memory untouched", async () => {
  const sent = [];
  const send = async (m) => { sent.push(m); };
  const common = { contracts, stock, today: TODAY, from, to: ["kevin@example.com"], send };
  let r = await runJob({ ...common, state: null });
  assert.equal(r.sent, true); assert.equal(sent.length, 1); assert.equal(r.fire.length, 41);   // 12 contracts at some level on 15 Nov + 29 products below their minimum
  assert.match(sent[0].raw, /Subject: /); assert.deepEqual(sent[0].to, ["kevin@example.com"]);
  r = await runJob({ ...common, state: r.state });
  assert.equal(r.sent, false); assert.equal(sent.length, 1, "nothing new, nothing sent");
  const failing = { ...common, send: async () => { throw new Error("sin conexión"); } };
  await assert.rejects(runJob({ ...failing, state: null }), /sin conexión/);
  r = await runJob({ ...common, state: null });   // the caller kept the old (empty) memory, so tomorrow everything is still pending
  assert.equal(r.fire.length, 41);
});

test("the job attaches the review page when asked", async () => {
  let got = null;
  await runJob({ contracts, stock, today: TODAY, from, to: ["k@example.com"], state: null, send: async (m) => { got = m; }, makeAttachment: () => ({ filename: "que-vence-2026-11-15.html", content: "<html>página</html>", contentType: "text/html; charset=utf-8" }) });
  assert.match(got.raw, /Content-Type: multipart\/mixed/);
  assert.match(got.raw, /filename="que-vence-2026-11-15\.html"/);
});

test("the saved page is one file that cannot reach out and survives odd characters in the data", () => {
  const html = buildPageHtml({ contracts: [{ name: "</script><b>x", expiry: 1, key: "k", kind: "", owner: "", cost: 0, id: "" }], stock: [], today: TODAY, brand: "Cuadra", assets: { css: "body{}", viewer: "var a='</script>';" } });
  assert.match(html, /connect-src 'none'/);
  assert.ok(!/<script[^>]+src=|<link[^>]+href=/i.test(html));
  assert.equal((html.match(/<\/script>/g) || []).length, 2, "only the two real closing tags: the data and the code cannot break out");
  assert.ok(!html.includes("</script><b>x"));
});

test("the command line: dry run writes the email, a second run is quiet, --today simulates a day, live needs credentials and a safe recipient", () => {
  const dir = mkdtempSync(join(tmpdir(), "job-"));
  const run = (args, env = {}) => spawnSync("node", ["job/run.mjs", "--state", join(dir, "state.json"), "--outbox", join(dir, "outbox"), ...args], { cwd: ROOT, env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
  let r = run(["--today", "2026-11-15"]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /41 avisos nuevos\. Correo guardado en outbox\/ \(prueba, no se mandó\)/);
  const files = readdirSync(join(dir, "outbox")); assert.equal(files.filter((f) => f.endsWith(".eml")).length, 1); assert.equal(files.filter((f) => f.endsWith(".html")).length, 1);
  const eml = readFileSync(join(dir, "outbox", files.find((f) => f.endsWith(".eml"))), "utf8");
  assert.match(eml, /filename="que-vence-2026-11-15\.html"/);
  r = run(["--today", "2026-11-15"]); assert.match(r.stdout, /sin avisos nuevos/);
  r = run(["--today", "2026-11-16"]); assert.match(r.stdout, /2 avisos nuevos/);   // K003 expired, K013 enters the 60-day window
  r = run(["--live", "--today", "2026-11-17"]); assert.equal(r.status, 2); assert.match(r.stderr, /SMTP_USER/);
  r = run(["--live", "--today", "2026-11-17"], { SMTP_USER: "a@example.com", SMTP_APP_PASSWORD: "x", MAIL_TO_DEMO: "kevin@example.com", MAIL_TO: "cliente@example.com" });
  assert.equal(r.status, 2); assert.match(r.stderr, /solo puede ir a las direcciones de MAIL_TO_DEMO/);
  writeFileSyncCorrupt(join(dir, "state.json"));
  r = run(["--today", "2026-11-18"]); assert.equal(r.status, 1); assert.match(r.stderr, /No se pudo leer el archivo de avisos ya enviados/);
  assert.ok(!existsSync(join(dir, "state.json.tmp")));
});
import { writeFileSync } from "node:fs";
function writeFileSyncCorrupt(p) { writeFileSync(p, "{ roto"); }

test("a live send through the command line reaches a mail server with the attachment, and the memory is saved only after", async () => {
  const smtp = await fakeSmtp({ user: "avisos@example.com", pass: "app-pass" });
  const dir = mkdtempSync(join(tmpdir(), "live-"));
  try {
    // an asynchronous child: the fake mail server lives in this same process and must be free to answer
    const r = await new Promise((resolve) => {
      const p = spawn("node", ["job/run.mjs", "--live", "--today", "2026-11-15", "--state", join(dir, "s.json")], { cwd: ROOT, env: { PATH: process.env.PATH, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_SECURE: "none", SMTP_USER: "avisos@example.com", SMTP_APP_PASSWORD: "app-pass", MAIL_TO_DEMO: "kevin@example.com", MAIL_FROM_NAME: "Avisos Cuadra" } });
      let stdout = "", stderr = ""; p.stdout.on("data", (d) => (stdout += d)); p.stderr.on("data", (d) => (stderr += d));
      p.on("close", (status) => resolve({ status, stdout, stderr }));
    });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(r.stdout, /Correo enviado a kevin@example\.com/);
    assert.equal(smtp.log.messages.length, 1);
    assert.match(smtp.log.messages[0], /multipart\/mixed/); assert.match(smtp.log.messages[0], /filename="que-vence-2026-11-15\.html"/);
    assert.ok(existsSync(join(dir, "s.json")));
  } finally { smtp.close(); }
});
