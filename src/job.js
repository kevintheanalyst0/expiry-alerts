// One run of the daily job: assess, decide what is new, write the email, send it, and only then return the next state
// (so a failed send is tried again tomorrow instead of being forgotten).
import { assess, decide, summarize } from "./warnings.js";
import { buildEmail } from "./email.js";
import { buildMime } from "./mime.js";

/**
 * contracts, stock: clean rows. state: what was already warned about (or null). today: day number.
 * send({raw, subject, to, from}) does the delivery (a file in a dry run, SMTP when live).
 * makeAttachment(assessed, today) -> {filename, content, contentType} or null.
 * Returns {sent, fire, email, state, summary}. Throws if the delivery fails: the caller then keeps the old state.
 */
export async function runJob({ contracts, stock, state, today, send, from, to, brand = "", makeAttachment = null, now = new Date() }) {
  const assessed = assess({ contracts, stock, today });
  const summary = summarize(assessed);
  const { fire, state: next } = decide(state, assessed, today);
  if (fire.length === 0) return { sent: false, fire: [], email: null, state: next, summary };
  const firstRun = !state || (!state.lastRun && Object.keys(state.items || {}).length === 0);
  const attachment = makeAttachment ? makeAttachment(assessed, today) : null;
  const email = buildEmail({ fire, summary, today, firstRun, brand, attachmentName: attachment ? attachment.filename : "" });
  const raw = buildMime({ from, to, subject: email.subject, text: email.text, html: email.html, attachments: attachment ? [attachment] : [], date: now });
  await send({ raw, subject: email.subject, to: to.slice(), from: from.address, html: email.html });
  return { sent: true, fire, email, state: next, summary };
}

/** Replays the job day by day from `start` for `days` days with an in-memory state (no files, no network). */
export async function simulate({ contracts, stock, start, days, state = null, send = async () => {}, ...rest }) {
  const timeline = [];
  for (let n = 0; n < days; n++) {
    const today = start + n;
    const r = await runJob({ contracts, stock, state, today, send, ...rest });
    state = r.state;
    if (r.sent) timeline.push({ today, fire: r.fire, subject: r.email.subject });
  }
  return { timeline, state };
}
