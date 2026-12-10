// "Today" for a business in Mexico, whatever the clock of the machine that runs the job says (a cloud server runs on UTC,
// where it is already tomorrow at 6 p. m. in Morelia).
import { isoToDay } from "../kit/src/core/index.js";

/** The calendar date (as a day number) in the given time zone at the instant `now`. */
export function todayDay(now = new Date(), timeZone = "America/Mexico_City") {
  const iso = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return isoToDay(iso);
}
