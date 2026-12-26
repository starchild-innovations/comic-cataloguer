
import fs from 'node:fs/promises';
import path from 'node:path';

const COUNTER_PATH = path.resolve('./data/daily_limits.json');
const DEFAULT_PER_DAY = 100;
let warned = false;

// The counter resets at midnight UTC.
function today() { return new Date().toISOString().slice(0, 10); }
// A whole number, 0 or more. Anything else ("2 per day", "-5", "1.5") is not a
// limit; without this it became NaN and nothing was ever refused.
export function maxPerDay() {
  const raw = String(process.env.DAILY_ENRICH_LIMIT ?? '').trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw && !warned) {
    warned = true;
    console.warn(`[limits] DAILY_ENRICH_LIMIT is not a whole number, so the default of ${DEFAULT_PER_DAY} cover reads a day is used.`);
  }
  return DEFAULT_PER_DAY;
}

async function readCounter() {
  let json = { date: today(), count: 0 };
  try { json = JSON.parse(await fs.readFile(COUNTER_PATH, 'utf8')); } catch {}
  if (!json || json.date !== today() || !Number.isFinite(json.count)) json = { date: today(), count: 0 };
  return json;
}

async function writeCounter(json) {
  await fs.mkdir(path.dirname(COUNTER_PATH), { recursive: true });
  await fs.writeFile(COUNTER_PATH, JSON.stringify(json));
}

// One change to the counter at a time, so parallel enriches can't all pass the
// check before any of them counts.
let queue = Promise.resolve();
function locked(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export async function canEnrich(){
  const json = await readCounter();
  const max = maxPerDay();
  return { allowed: json.count < max, remaining: Math.max(0, max - json.count) };
}

// Takes one of today's cover reads before the OpenAI call is made. Give it back with
// releaseEnrich() only if OpenAI did not answer: a read it answered is billed.
export function reserveEnrich(){
  return locked(async () => {
    const json = await readCounter();
    const max = maxPerDay();
    if (json.count >= max) return { allowed: false, remaining: 0 };
    json.count++;
    await writeCounter(json);
    return { allowed: true, remaining: Math.max(0, max - json.count) };
  });
}

export function releaseEnrich(){
  return locked(async () => {
    const json = await readCounter();
    if (json.count > 0) {
      json.count--;
      await writeCounter(json);
    }
  });
}
