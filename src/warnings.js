// What is due, and what is new. Pure functions on day numbers (days since 1970-01-01, as in the kit); the clock is always
// passed in, never read, so any date can be simulated.

/** Contract levels, from calm to urgent. rank 0 = nothing to say yet. */
export const CONTRACT_LEVELS = [
  { rank: 0, id: "ok", within: Infinity },
  { rank: 1, id: "d60", within: 60 },
  { rank: 2, id: "d30", within: 30 },
  { rank: 3, id: "d15", within: 15 },
  { rank: 4, id: "d7", within: 7 },
  { rank: 5, id: "expired", within: -1 },
];
/** Stock levels. */
export const STOCK_LEVELS = [{ rank: 0, id: "ok" }, { rank: 1, id: "low" }, { rank: 2, id: "out" }];

/** Days left until the expiry date: 0 = it expires today, negative = already expired. */
export const daysLeft = (expiry, today) => expiry - today;

export function contractRank(days) {
  if (days < 0) return 5;
  if (days <= 7) return 4;
  if (days <= 15) return 3;
  if (days <= 30) return 2;
  if (days <= 60) return 1;
  return 0;
}
export const stockRank = (onHand, min) => (onHand <= 0 ? 2 : onHand < min ? 1 : 0);

/** Every contract and stock line with its days left / shortage and its level on `today`. */
export function assess({ contracts = [], stock = [], today }) {
  return {
    contracts: contracts.map((c) => { const days = daysLeft(c.expiry, today); return { ...c, kind_: "contract", days, rank: contractRank(days) }; }),
    stock: stock.map((s) => ({ ...s, kind_: "stock", missing: Math.max(0, s.min - s.onHand), rank: stockRank(s.onHand, s.min) })),
  };
}

const stateKey = (item) => `${item.kind_}:${item.key}`;

/**
 * Compare today's levels with what was already warned about. A warning fires when an item reaches a more urgent level
 * than the last one told. Only the current level fires, even if days were skipped (a server that was off for a week does
 * not send three emails at once). A renewed contract (a different expiry date) starts from zero again, and a stock line
 * that recovers is forgotten so it can warn again if it drops again.
 * state: {version, lastRun, items:{[kind:key]:{rank, expiry?}}}. Returns {fire:[item…], state:next}.
 */
export function decide(state, assessed, today) {
  const prev = (state && state.items) || {};
  const items = { ...prev }, fire = [];
  for (const item of [...assessed.contracts, ...assessed.stock]) {
    const k = stateKey(item), before = prev[k];
    const was = before && (item.kind_ !== "contract" || before.expiry === item.expiry) ? before.rank : 0;
    if (item.rank > was) fire.push(item);
    if (item.rank === 0) delete items[k];
    else items[k] = item.kind_ === "contract" ? { rank: item.rank, expiry: item.expiry } : { rank: item.rank };
  }
  return { fire, state: { version: 1, lastRun: today, items } };
}

/** Today's totals for the page and the email footer. */
export function summarize(assessed) {
  const c = assessed.contracts, s = assessed.stock;
  const count = (rank) => c.filter((x) => x.rank === rank).length;
  return {
    expired: count(5), d7: count(4), d15: count(3), d30: count(2), d60: count(1),
    within30: c.filter((x) => x.rank >= 2).length, out: s.filter((x) => x.rank === 2).length, low: s.filter((x) => x.rank === 1).length,
    monthlyCostWithin30: c.filter((x) => x.rank >= 2 && x.rank < 5).reduce((t, x) => t + x.cost, 0),
  };
}
