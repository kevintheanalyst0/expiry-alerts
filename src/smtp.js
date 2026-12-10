// A small SMTP client (STARTTLS on 587, implicit TLS on 465, or plain for tests): connect, EHLO, AUTH PLAIN, send one message.
// No dependencies. It never logs the password and gives up after a timeout.
import net from "node:net";
import tls from "node:tls";

// SNI (servername) must be a host name; TLS forbids sending an IP address there.
const sni = (host) => (net.isIP(host) ? {} : { servername: host });

export class SmtpError extends Error {}

function lineReader(socket) {
  let buf = "";
  const waiting = [];
  const lines = [];
  const feed = () => { while (waiting.length && lines.length) waiting.shift().resolve(lines.shift()); };
  const onData = (d) => { buf += d.toString("utf8"); let i; while ((i = buf.indexOf("\r\n")) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 2); } feed(); };
  const onEnd = () => { while (waiting.length) waiting.shift().reject(new SmtpError("La conexión se cerró antes de tiempo")); };
  socket.on("data", onData); socket.on("end", onEnd); socket.on("close", onEnd); socket.on("error", (e) => { while (waiting.length) waiting.shift().reject(e); });
  return {
    next: () => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); feed(); }),
    detach: () => { socket.off("data", onData); socket.off("end", onEnd); socket.off("close", onEnd); },
  };
}

/** Read one (possibly multi-line) reply: returns {code, text}. */
async function reply(reader) {
  const out = [];
  for (;;) {
    const line = await reader.next();
    out.push(line.slice(4));
    if (line[3] !== "-") return { code: Number(line.slice(0, 3)), text: out.join("\n") };
  }
}

const dotStuff = (raw) => raw.replace(/\r\n\./g, "\r\n..").replace(/^\./, "..");

/**
 * Send one message. Options: host, port, secure ("starttls" | "tls" | "none"), user, pass, from (address), to ([addresses]),
 * raw (the whole message), timeoutMs, rejectUnauthorized (false only for a test server with a self-made certificate).
 */
export async function sendMail({ host, port = 587, secure = "starttls", user = "", pass = "", from, to, raw, timeoutMs = 25000, rejectUnauthorized = true, ehloName = "localhost" }) {
  const connect = () => new Promise((resolve, reject) => {
    const s = secure === "tls" ? tls.connect({ host, port, rejectUnauthorized, ...sni(host) }, () => resolve(s)) : net.connect({ host, port }, () => resolve(s));
    s.once("error", reject);
  });
  let socket = await connect();
  const timer = setTimeout(() => socket.destroy(new SmtpError("El servidor de correo tardó demasiado en responder")), timeoutMs);
  try {
    let reader = lineReader(socket);
    const expect = async (codes, what) => { const r = await reply(reader); if (!codes.includes(Math.floor(r.code / 100))) throw new SmtpError(`El servidor de correo rechazó ${what} (${r.code}): ${r.text.split("\n")[0]}`); return r; };
    const cmd = async (line, codes, what) => { socket.write(line + "\r\n"); return expect(codes, what); };
    await expect([2], "la conexión");
    let ehlo = await cmd(`EHLO ${ehloName}`, [2], "el saludo");
    if (secure === "starttls") {
      await cmd("STARTTLS", [2], "el cifrado");
      reader.detach();
      socket = await new Promise((resolve, reject) => { const t = tls.connect({ socket, rejectUnauthorized, ...sni(host) }, () => resolve(t)); t.once("error", reject); });
      reader = lineReader(socket);
      ehlo = await cmd(`EHLO ${ehloName}`, [2], "el saludo cifrado");
    }
    if (user) {
      const token = Buffer.from(`\0${user}\0${pass}`).toString("base64");
      await cmd(`AUTH PLAIN ${token}`, [2], "el usuario o la contraseña de aplicación");
    }
    await cmd(`MAIL FROM:<${from}>`, [2], "el remitente");
    for (const r of to) await cmd(`RCPT TO:<${r}>`, [2], `el destinatario ${r}`);
    await cmd("DATA", [3], "el mensaje");
    socket.write(dotStuff(raw).replace(/\r\n?$/, "") + "\r\n.\r\n");
    const done = await expect([2], "el mensaje");
    try { socket.write("QUIT\r\n"); } catch { /* the server may already be gone */ }
    return { accepted: to, reply: done.text.split("\n")[0] };
  } finally {
    clearTimeout(timer);
    socket.end();
  }
}
