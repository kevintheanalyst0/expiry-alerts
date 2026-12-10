// A fake SMTP server for the tests: plain or with STARTTLS (a throw-away self-made certificate), records what it receives.
import net from "node:net";
import tls from "node:tls";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function makeCert() {
  const dir = mkdtempSync(join(tmpdir(), "cert-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
  return { key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) };
}

/** options: {user, pass, starttls: {key,cert}, silent: true (never answers), rejectRcpt: "address"} */
export function fakeSmtp(options = {}) {
  const log = { commands: [], messages: [], authed: false, tls: false };
  const server = net.createServer((raw) => {
    if (options.silent) return;
    let socket = raw, buf = "", data = null;
    const say = (s) => socket.write(s + "\r\n");
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buf.slice(0, end); buf = buf.slice(end + 5);
          log.messages.push(data.replace(/\r\n\.\./g, "\r\n.").replace(/^\.\./, ".")); data = null;
          say("250 2.0.0 queued as FAKE1"); continue;
        }
        const i = buf.indexOf("\r\n"); if (i < 0) return;
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        log.commands.push(line.startsWith("AUTH") ? "AUTH ***" : line);
        if (/^EHLO/i.test(line)) { socket.write(`250-fake\r\n${options.starttls && !log.tls ? "250-STARTTLS\r\n" : ""}250 AUTH PLAIN\r\n`); }
        else if (/^STARTTLS/i.test(line)) {
          say("220 ready"); socket.removeListener("data", onData);
          const t = new tls.TLSSocket(socket, { isServer: true, key: options.starttls.key, cert: options.starttls.cert });
          socket = t; log.tls = true; t.on("data", onData); t.on("error", () => {});
        }
        else if (/^AUTH PLAIN/i.test(line)) {
          const [, u, p] = Buffer.from(line.slice(11), "base64").toString().split("\0");
          if (u === options.user && p === options.pass) { log.authed = true; say("235 2.7.0 ok"); } else say("535 5.7.8 bad credentials");
        }
        else if (/^MAIL FROM/i.test(line)) say("250 ok");
        else if (/^RCPT TO/i.test(line)) say(options.rejectRcpt && line.includes(options.rejectRcpt) ? "550 5.1.1 no such user" : "250 ok");
        else if (/^DATA/i.test(line)) { say("354 go"); data = ""; }
        else if (/^QUIT/i.test(line)) { say("221 bye"); socket.end(); }
        else say("502 not implemented");
      }
    };
    raw.on("data", onData); raw.on("error", () => {});
    say("220 fake ESMTP");
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ port: server.address().port, log, close: () => server.close() })));
}
