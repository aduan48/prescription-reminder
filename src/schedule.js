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

export const keyOf = dose => `${dose.med.id}/${dose.day}`;
export const WAIT = 2 * MINUTE; // between drops; public/wait.m4a is silent for the same time, so change both
const readyAt = (dose, used) => (used.get(keyOf(dose)) ?? -Infinity) + WAIT;

/** "left", "right", or null when the name does not say, which counts as the same eye as any other. */
function eyeOf(med) {
  const name = `${med.name} ${med.zh ?? ""}`, left = /\bleft\b|左/i.test(name), right = /\bright\b|右/i.test(name);
  return left === right ? null : left ? "left" : "right";
}

/** Milliseconds until this med can follow the drops already used in the same eye. */
export function waitLeft(med, doses, used, now) {
  const eye = eyeOf(med), same = doses.filter(d => !eye || !eyeOf(d.med) || eyeOf(d.med) === eye);
  return Math.max(0, ...same.map(d => readyAt(d, used) - now));
}

/** Milliseconds since the user should have acted; negative while waiting between drops. */
export const lateness = (doses, used, now) =>
  now - Math.max(...doses.map(d => Math.max(dueAt(d.med, d.day), readyAt(d, used))));
