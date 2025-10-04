
import fs from 'node:fs/promises';
import path from 'node:path';

const COUNTER_PATH = path.resolve('./data/daily_limits.json');

export async function canEnrich(){
  const max = Number(process.env.DAILY_ENRICH_LIMIT || 100);
  const today = new Date().toISOString().slice(0,10);
  let json = { date: today, count: 0 };
  try { json = JSON.parse(await fs.readFile(COUNTER_PATH, 'utf8')); } catch {}
  if (json.date !== today) json = { date: today, count: 0 };
  return { allowed: json.count < max, remaining: Math.max(0, max - json.count) };
}

export async function incEnrich(){
  const today = new Date().toISOString().slice(0,10);
  let json = { date: today, count: 0 };
  try { json = JSON.parse(await fs.readFile(COUNTER_PATH, 'utf8')); } catch {}
  if (json.date !== today) json = { date: today, count: 0 };
  json.count++;
  await fs.mkdir(path.dirname(COUNTER_PATH), { recursive: true });
  await fs.writeFile(COUNTER_PATH, JSON.stringify(json));
}
