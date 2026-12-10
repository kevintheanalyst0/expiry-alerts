// Builds the raw email (RFC 5322 / MIME) for both the .eml file of a dry run and the SMTP conversation. No dependencies.
const CRLF = "\r\n";
const b64 = (buf) => Buffer.from(buf).toString("base64");
const wrap = (s, n = 76) => (s.match(new RegExp(`.{1,${n}}`, "g")) || []).join(CRLF);
const ascii = (s) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047 encoded words for a header value with accents, split so no line is too long. */
export function encodeHeader(value) {
  if (ascii(value)) return value;
  const chars = [...value], chunks = [];
  let cur = "";
  for (const ch of chars) { if (Buffer.byteLength(cur + ch) > 36) { chunks.push(cur); cur = ""; } cur += ch; }
  if (cur) chunks.push(cur);
  return chunks.map((c) => `=?UTF-8?B?${b64(c)}?=`).join(`${CRLF} `);
}
const address = ({ name, address: a }) => (name ? `${encodeHeader(name.replace(/"/g, ""))} <${a}>` : a);
const boundary = (tag) => `----=_${tag}_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
const part = (type, content) => [`Content-Type: ${type}; charset=utf-8`, "Content-Transfer-Encoding: base64", "", wrap(b64(content))].join(CRLF);

/**
 * from: {name, address}. to: [addresses]. attachments: [{filename, content (string|Buffer), contentType}].
 * Returns the whole message as one string with CRLF line ends.
 */
export function buildMime({ from, to, subject, text, html, attachments = [], date = new Date(), domain = "localhost" }) {
  const alt = boundary("alt"), mixed = boundary("mixed");
  const altBody = [`--${alt}`, part("text/plain", text), `--${alt}`, part("text/html", html), `--${alt}--`].join(CRLF);
  const headers = [
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `From: ${address(from)}`,
    `To: ${to.join(", ")}`,
    `Subject: ${encodeHeader(subject)}`,
    `Message-ID: <${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}@${domain}>`,
    "MIME-Version: 1.0",
  ];
  if (!attachments.length) return [...headers, `Content-Type: multipart/alternative; boundary="${alt}"`, "", altBody, ""].join(CRLF);
  const files = attachments.map((a) => [`--${mixed}`, `Content-Type: ${a.contentType || "application/octet-stream"}; name="${encodeHeader(a.filename)}"`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${encodeHeader(a.filename)}"`, "", wrap(b64(a.content))].join(CRLF));
  return [...headers, `Content-Type: multipart/mixed; boundary="${mixed}"`, "", `--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, "", altBody, ...files, `--${mixed}--`, ""].join(CRLF);
}
