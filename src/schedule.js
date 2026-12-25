// Times here are wall-clock times in the user's zone, held in the UTC fields of a Date.
const MINUTE = 60_000, DAY = 86_400_000;
const WINDOW = 4 * 60 * MINUTE; // after this a dose counts as missed and the nagging stops

export const localNow = (tz, at = new Date()) =>
  new Date(at.toLocaleString("sv-SE", { timeZone: tz }).replace(" ", "T") + "Z");
export const dayOf = (now, daysAgo = 0) => new Date(now - daysAgo * DAY).toISOString().slice(0, 10);
const dueAt = (med, day) => Date.parse(`${day}T${med.time}Z`);

/** One of: taken, none (before the med was added), later, due, missed. */
export function status(med, day, now, taken) {
  const at = dueAt(med, day);
  if (taken.has(`${med.id}/${day}`)) return "taken";
  if (at < Date.parse(med.created + "Z")) return "none";
  if (now < at) return "later";
  return now < at + WINDOW ? "due" : "missed";
}

/** Includes yesterday, so a late-evening dose keeps nagging past midnight. */
export const dueDoses = (meds, taken, now) =>
  meds.flatMap(med => [dayOf(now, 1), dayOf(now)]
    .filter(day => status(med, day, now, taken) === "due").map(day => ({ med, day })));

/** Every minute for 15 minutes, then every 5. */
export function shouldNag(doses, now) {
  if (!doses.length) return false;
  const late = Math.floor((now - Math.max(...doses.map(d => dueAt(d.med, d.day)))) / MINUTE);
  return late < 15 || late % 5 === 0;
}
