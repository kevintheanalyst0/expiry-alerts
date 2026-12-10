# expiry-alerts

**Qué vence / Aviso antes de que algo venza o se agote** (sample 8 of 8): a daily job checks
contract and stock files and emails what is new, plus a page to review everything that is due. It is a **sample** of what can be
built, shown on the site with invented data; each real project is built for its own case.

## What it does

| Piece | Behaviour |
|---|---|
| Rules | A contract warns at 60, 30, 15 and 7 days before its expiry date (day 0 counts as "7 or less") and once when it has expired. Stock warns when a line drops below its minimum, and again when it reaches zero. |
| Once only | Each level fires once per item. A renewed contract (a different date) starts again from zero; a stock line that recovers is forgotten so it can warn again. If the server was off for weeks, only the current level fires, never every level it missed. |
| The email | One a day, only when something is new, in plain Spanish, most urgent first, with the review page attached as one file (works offline). The first email lists everything that is already due. |
| The page | Drop the contracts file and/or the stock file (both optional): totals, five lanes by urgency with search and filters, products below their minimum, the email as it would arrive, a date you can move to see any other day, CSV/Excel download, and "Guardar" (one self-contained file). |
| Files | Excel or CSV, columns recognised by name or matched by hand. Contracts need a name and an expiry date; stock needs a product, a quantity and a minimum. Type, responsible, cost and branch are optional. |
| Privacy | In the page, files are processed in the browser and never uploaded. The job reads local files and sends only the email. |

## The daily job

```bash
node job/run.mjs                        # check today (Mexico City date), DRY RUN: writes outbox/*.eml and *.html, sends nothing
node job/run.mjs --today 2026-12-01     # pretend it is that day (needs the same --state to see "only what is new")
node job/run.mjs --simulate 150         # replay 150 days and print what would be sent each day (no files, no network)
node job/run.mjs --live                 # really send; only to MAIL_TO_DEMO (see .env.example); needs SMTP_USER and SMTP_APP_PASSWORD
```

Options: `--contracts <file> --stock <file> --state <file> --outbox <dir> --brand <name> --no-attachment --allow-third-parties`.
The memory of what was already warned about is `state.json` (git-ignored), written only after the email was accepted; if it cannot be
read the job stops instead of re-sending everything. A cron line or a systemd timer on the machine that hosts it is all the scheduling
needed. "Today" is always the date in `America/Mexico_City`.

## Commands

```bash
npm test                # 21 tests (rules against an independent Python replay, email, MIME, SMTP incl. STARTTLS against a fake server, the job, the command line)
npm run browser-test    # 10 real-browser checks (Edge from WSL): numbers against an independent computation, moving the date, the saved page, odd files, privacy
npm run serve           # http://127.0.0.1:4196/index.html  (add ?sample to skip the first screen)
npm run shots           # phone and desktop screenshots into demo/screenshots/ and the example email into demo/
npm run make-sample     # rebuild data/contratos-ejemplo.csv and data/inventario-ejemplo.csv from ../common
python3 tools/expected-fires.py   # rebuild tests/fixtures/expected-fires.json (independent replay of the rules)
```

## Layout

| Path | What |
|---|---|
| `src/` | Logic with no DOM, shared by the page and the job: `columns.js`, `prepare.js`, `warnings.js` (levels, what is new), `clock.js`, `email.js`, `mime.js`, `smtp.js`, `job.js`, `files.js`. |
| `job/run.mjs` | The command line of the daily job. |
| `app/` | The page: `main.js` (flow), `review.js` (the review screen, shared with the saved file), `view.js`, `page-file.js`, `viewer.js`, `selftest.*`. |
| `kit/` | A copy of the shared `web-kit`. Never edited here. |
| `data/` | The two sample files (invented data; the sample's "today" is 2026-11-15). |
| `tests/`, `tools/` | Node tests with a fake mail server; sample builder, screenshots, bundler. |

## Known limits

- The SMTP sender was verified against a fake server (plain and STARTTLS). Its first conversation with a real provider is the live check:
  it needs a sender mailbox with an app password, which only the account owner can create (see `.env.example`).
- A personal Gmail is fine for a demo (about 500 messages a day); a real client's warnings go through the client's own mail setup.
- Warnings to third parties, WhatsApp and a multi-client platform are out of scope.
- Phone checks use a Chromium window of phone width; real iPhone Safari is not tested from here.
