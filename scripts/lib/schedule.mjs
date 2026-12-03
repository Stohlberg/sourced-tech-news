// Update frequency. The workflow wakes every hour; the script only does real work when an update is due.
// Edit config.json: updatesPerDay (1-24) and storiesPerRun (1-25). Manual runs always go through.
import { readFile } from 'node:fs/promises';

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);

export async function loadConfig(path) {
  let raw = {};
  try { raw = JSON.parse(await readFile(path, 'utf8')); } catch {}
  return { updatesPerDay: clamp(raw.updatesPerDay, 1, 24, 2), storiesPerRun: clamp(raw.storiesPerRun, 1, 25, 12) };
}

export const intervalHours = (updatesPerDay) => 24 / updatesPerDay;

/** Due when the last update is at least one interval old (20 min of slack, GitHub's cron can be late). */
export function isDue(lastIso, updatesPerDay, now = Date.now()) {
  const last = Date.parse(lastIso || '');
  if (!Number.isFinite(last)) return true;
  return now - last >= intervalHours(updatesPerDay) * 36e5 - 20 * 6e4;
}
