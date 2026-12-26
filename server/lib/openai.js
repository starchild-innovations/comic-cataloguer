import OpenAI from 'openai';
import fs from 'node:fs/promises';
import 'dotenv/config';
import { DEFAULT_MODEL } from './models.js';

export const OPENAI_TIMEOUT_MS = 90_000;

// Made on first use, so the app starts (and shows your collection) without a key.
let cachedClient = null;
export function getClient() {
  if (cachedClient) return cachedClient;
  if (!String(process.env.OPENAI_API_KEY || '').trim()) {
    const err = new Error('OPENAI_API_KEY is not set. Add your OpenAI API key to .env, then restart the app.');
    err.status = 503;
    throw err;
  }
  // A reply that never comes ends in about three minutes at most (two tries of 90 s),
  // not the SDK's default of 10 minutes for each of three tries.
  cachedClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: OPENAI_TIMEOUT_MS, maxRetries: 1 });
  return cachedClient;
}

// An answer the model declined to give, from either API: a Responses API
// `refusal` part or a Chat Completions `message.refusal`.
export function refusalOf(resp) {
  const chat = resp?.choices?.[0]?.message?.refusal;
  if (chat) return String(chat);
  for (const item of Array.isArray(resp?.output) ? resp.output : []) {
    for (const part of Array.isArray(item?.content) ? item.content : []) {
      if (part?.type === 'refusal') return String(part.refusal || 'refused');
    }
  }
  return null;
}

// OpenAI answered, but declined. Reported as a failure (nothing is saved), in plain words.
function declined(what, refusal) {
  const err = new Error(`OpenAI declined to ${what}${refusal ? ` ("${trim(refusal, 160)}")` : ''}. Nothing was changed.`);
  err.status = 502;
  err.answered = true;
  return err;
}

// A reply that is not JSON at all (a proxy's error page, for example) makes the SDK's
// fetch throw a bare parser error; say what happened instead.
async function ask(call) {
  try { return await call(); }
  catch (e) {
    if (!(e instanceof SyntaxError) && e?.type !== 'invalid-json') throw e;
    const err = new Error('OpenAI sent a reply the app could not read. Nothing was changed. Try again.');
    err.status = 502;
    err.answered = true;
    err.cause = e;
    throw err;
  }
}

// GPT-6 Luna reasons before it answers unless it is told not to. The jobs here are short
// look-ups that never used reasoning: 'none' keeps them quick, adds no hidden tokens to
// the bill, and is what lets the low temperature below through. Many other models refuse
// 'none', or the setting itself, so only this one is sent it.
export function effortFor(model) {
  return /^gpt-6-luna(-\d{4}-\d{2}-\d{2})?$/.test(model) ? 'none' : undefined;
}

// Settings a model may refuse: a low temperature (prices and listings ask for steady
// answers) and JSON mode (every prompt also asks for JSON in words). A model that refuses
// one is asked again without it, and it is left out from then on.
const REFUSABLE = { temperature: /temperature/i, response_format: /response_format|text\.format|json_object|json mode/i };
const leftOut = new Map(); // model → the settings it refused
const refusedSetting = (e, tried = new Set()) => e?.status === 400
  ? Object.keys(REFUSABLE).find(k => !tried.has(k) && REFUSABLE[k].test(`${e.param || ''} ${e.message || ''}`))
  : undefined;
const leaveOut = (model, setting) => leftOut.set(model, new Set([...(leftOut.get(model) || []), setting]));

async function chat(body) {
  const effort = effortFor(body.model);
  const full = { ...body, temperature: 0.2, ...(effort ? { reasoning_effort: effort } : {}) };
  const without = new Set(leftOut.get(body.model));
  for (;;) {
    const params = Object.fromEntries(Object.entries(full).filter(([k]) => !without.has(k)));
    try {
      const resp = await ask(() => getClient().chat.completions.create(params));
      without.forEach(k => leaveOut(body.model, k));
      return resp;
    } catch (e) {
      const setting = refusedSetting(e, without);
      if (!setting) throw e;
      without.add(setting);
    }
  }
}

// Toggle verbose logs
const DEBUG = String(process.env.DEBUG_OPENAI || '0') === '1';
const log = (...a) => { if (DEBUG) console.log('[OPENAI]', ...a); };

function trim(s, n = 1200) {
  if (s == null) return '';
  const t = String(s);
  return t.length > n ? t.slice(0, n) + '…[truncated]' : t;
}

function safeJSON(o) {
  try { return JSON.stringify(o, null, 2); } catch { return '[Unserializable]'; }
}

/** Remove ```...``` fences and extract the first {...} block for JSON.parse */
function extractJSONBlock(text) {
  if (!text) return null;
  let s = String(text).trim();

  // strip code fences like ```json ... ```
  if (s.startsWith('```')) {
    // remove opening fence with optional language
    s = s.replace(/^```[a-zA-Z0-9_-]*\s*/,'');
    // remove trailing fence
    s = s.replace(/```$/, '').trim();
  }

  // If it still has extra prose, find the first {...} block
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    s = s.slice(start, end + 1);
  }
  return s;
}

/** Normalize LLM price payload into the shape we expect */
export function normalizePriceJSON(obj) {
  if (!obj || typeof obj !== 'object') return null;

  // factors: ensure array of strings
  if (obj.factors && !Array.isArray(obj.factors)) {
    if (typeof obj.factors === 'object') {
      obj.factors = Object.entries(obj.factors).map(([k, v]) => `${k}: ${v}`);
    } else if (typeof obj.factors === 'string') {
      obj.factors = [obj.factors];
    } else {
      obj.factors = [];
    }
  }
  if (!obj.factors) obj.factors = [];

  // confidence: map strings to numbers. An estimate that states none gets none.
  if (typeof obj.confidence === 'string') {
    const m = { low: 0.4, medium: 0.6, high: 0.8 };
    const key = obj.confidence.trim().toLowerCase();
    obj.confidence = m[key] ?? (key ? Number(key) : null);
  }
  // coerce numeric fields
  ['suggested','low','mid','high','confidence'].forEach(k => {
    if (obj[k] != null) obj[k] = Number(obj[k]);
  });

  // No price at all means no estimate: never invent one.
  if (!isFinite(obj.suggested)) {
    if (isFinite(obj.low) && isFinite(obj.high)) obj.suggested = Math.round((obj.low + obj.high) / 2);
    else if (isFinite(obj.mid)) obj.suggested = obj.mid;
    else return null;
  }
  // $0 is not a price either, and must not be rounded up to the $1 minimum.
  if (!(obj.suggested > 0)) return null;
  if (!isFinite(obj.low)) obj.low = Math.round(obj.suggested * 0.8);
  if (!isFinite(obj.high)) obj.high = Math.round(obj.suggested * 1.25);
  if (!isFinite(obj.mid)) obj.mid = Math.round((obj.low + obj.high) / 2);
  if (!Number.isFinite(obj.confidence)) obj.confidence = null;

  return obj;
}

/** A listing draft as { title, bullets: [string], hashtags: [string] }, or null if there is nothing to show. */
export function normalizeListingJSON(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const list = (v, splitter) => {
    if (Array.isArray(v)) return v.map(s => String(s ?? '').trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(splitter).map(s => s.trim()).filter(Boolean);
    return [];
  };
  const out = {
    title: typeof obj.title === 'string' ? obj.title.trim() : (obj.title == null ? '' : String(obj.title)),
    bullets: list(obj.bullets, /\r?\n/).map(s => s.replace(/^[-*•]\s*/, '')),
    hashtags: list(obj.hashtags, /[\s,]+/)
  };
  if (!out.title && !out.bullets.length) return null;
  return out;
}

export function getModels(){
  const m = {
    vision: process.env.OPENAI_MODEL_VISION || DEFAULT_MODEL,
    text: process.env.OPENAI_MODEL_TEXT || DEFAULT_MODEL
  };
  log('Models:', m);
  return m;
}

export async function visionEnrich({ displayPath, ocrText, userHint }){
  const t0 = Date.now();
  const { vision } = getModels();
  const imgBuf = await fs.readFile(displayPath);
  const b64 = imgBuf.toString('base64');

  const system =
    'You are a comic-book metadata expert. Given a cover image (and optional OCR text), ' +
    'extract: title, series, issueNumber, publisher, coverDate (YYYY-MM-DD or YYYY-MM), ' +
    'primaryCharacters (top 1–5), variant (bool + label), barcode (if visible), summary (max 60 words), ' +
    'keywords (<=10), confidence 0–1. If unknown, return null. Be conservative. ' +
    'Return strictly JSON with keys: title, series, issueNumber, publisher, coverDate, ' +
    'primaryCharacters, variant:{isVariant,label}, barcode, summary, keywords, confidence.';

  const userContent = [
    { type: 'input_text', text: 'Hints: ' + (userHint || '') + '\nOCR: ' + (ocrText || '') },
    { type: 'input_image', image_url: 'data:image/jpeg;base64,' + b64 }
  ];

  log('visionEnrich → request', { model: vision, displayPath, ocrLen: (ocrText || '').length });

  const effort = effortFor(vision);
  async function callResponses(jsonMode){
    const base = {
      model: vision,
      ...(effort ? { reasoning: { effort } } : {}),
      input: [
        { role: 'system', content: system },
        { role: 'user', content: userContent }
      ]
    };
    // New-style JSON mode (some server versions require this)
    if (jsonMode === 'new') {
      base.text = { format: { type: 'json_object' } };
    } else if (jsonMode === 'old') {
      // Old-style JSON mode (some server/SDK combos still expect this)
      base.response_format = { type: 'json_object' };
    }
    return ask(() => getClient().responses.create(base));
  }

  let resp;
  try {
    // Try new-style first, unless this model has already refused JSON mode
    resp = await callResponses(leftOut.get(vision)?.has('response_format') ? 'none' : 'new');
  } catch (e1) {
    log('visionEnrich → new-style JSON mode failed:', e1?.status, e1?.message || e1);
    // Only a rejected request (400) can be about the JSON-mode parameter; a bad
    // key, missing credit or outage is reported as it is.
    if (e1?.status !== 400) throw e1;
    // Retry once with old-style
    try {
      resp = await callResponses('old');
    } catch (e2) {
      log('visionEnrich → old-style JSON mode also failed:', e2?.status, e2?.message || e2);
      // A model without JSON mode: the prompt still asks for JSON.
      if (refusedSetting(e1) !== 'response_format') throw e2;
      resp = await callResponses('none');
      leaveOut(vision, 'response_format');
    }
  }

  const refusal = refusalOf(resp);
  if (refusal) throw declined('read this cover', refusal);
  // Only the model's text is read as the cover's details, never the response itself.
  const raw = typeof resp?.output_text === 'string' ? resp.output_text : '';
  log('visionEnrich → raw output_text:', trim(raw));
  log('visionEnrich → meta:', { id: resp?.id, model: resp?.model, timeMs: Date.now() - t0 });
  if (!raw.trim()) return null;

  try {
    // strip any code fences just in case
    const jsonStr = extractJSONBlock(raw);
    const parsed = jsonStr ? JSON.parse(jsonStr) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    // light normalization to avoid nulls/shape mismatches
    const norm = parsed;
    if (!Array.isArray(norm.primaryCharacters)) norm.primaryCharacters = norm.primaryCharacters ? [String(norm.primaryCharacters)] : [];
    if (!norm.variant || typeof norm.variant !== 'object') norm.variant = { isVariant: false, label: '' };
    if (norm.variant.label == null) norm.variant.label = '';
    if (!Array.isArray(norm.keywords)) norm.keywords = norm.keywords ? [String(norm.keywords)] : [];
    if (typeof norm.confidence !== 'number') {
      const c = String(norm.confidence ?? '').toLowerCase();
      const map = { low: 0.4, medium: 0.6, high: 0.8 };
      // A reply that states no confidence gets none; the app shows no figure then.
      norm.confidence = Number.isFinite(Number(norm.confidence)) ? Number(norm.confidence) : (map[c] ?? null);
    }

    log('visionEnrich → parsed/normalized:', trim(safeJSON(norm)));
    return norm;
  } catch (e) {
    log('visionEnrich → parse error. Returning null.', e?.message || e);
    return null;
  }
}

export async function priceWithLLM({ meta, condition, heuristicNotes }){
  const t0 = Date.now();
  const { text } = getModels();

  const prompt =
    'Given metadata (JSON), estimate resale price (USD) for a raw copy assuming typical online marketplaces. ' +
    'Provide low/mid/high and a suggested single number. Consider publisher, key characters, era, first appearances, ' +
    'variant, and condition (1–10). Explain factors briefly. Return strictly JSON { suggested, low, mid, high, factors, confidence }.\n\n' +
    'metadata: ' + JSON.stringify(meta) + '\n' +
    'condition: ' + JSON.stringify(condition) + '\n' +
    'notes: ' + (heuristicNotes || '');

  log('priceWithLLM → request', {
    model: text, condition,
    metaPreview: trim(safeJSON(meta), 1000),
    notes: heuristicNotes
  });

  let resp;
  try {
    resp = await chat({
      model: text,
      response_format: { type: 'json_object' },   // <— force JSON mode
      messages: [
        { role: 'system', content: 'You are a pricing assistant for vintage and modern comic books. Be conservative if unsure.' },
        { role: 'user', content: prompt }
      ]
    });
  } catch (e) {
    log('priceWithLLM → API ERROR', e?.status || '', e?.message || e);
    throw e;
  }

  const refusal = refusalOf(resp);
  if (refusal) throw declined('price this comic', refusal);
  const choice = resp?.choices?.[0]?.message?.content || '';
  log('priceWithLLM → raw message:', trim(choice));
  log('priceWithLLM → usage:', resp?.usage);
  log('priceWithLLM → meta:', { id: resp?.id, model: resp?.model, timeMs: Date.now() - t0 });

  try {
    const jsonStr = extractJSONBlock(choice);
    const parsed = jsonStr ? JSON.parse(jsonStr) : null;
    const normalized = normalizePriceJSON(parsed);
    log('priceWithLLM → parsed/normalized:', normalized);
    return normalized;
  } catch (e) {
    log('priceWithLLM → parse error. Returning null.', e?.message || e);
    return null;
  }
}

export async function listingWithLLM(meta){
  const t0 = Date.now();
  const { text } = getModels();

  const prompt =
    'Create a concise 70-char title and 3–5 bullets for a sale listing. Emphasize series, issue, characters, variant, year. ' +
    'No hyperbole. Return strictly JSON { title, bullets:[], hashtags:[] }.\n\n' +
    'metadata: ' + JSON.stringify(meta);

  log('listingWithLLM → request', { model: text, metaPreview: trim(safeJSON(meta), 1000) });

  let resp;
  try {
    resp = await chat({
      model: text,
      response_format: { type: 'json_object' },   // <— force JSON mode
      messages: [
        { role: 'system', content: 'You write concise, factual marketplace listings for comic books.' },
        { role: 'user', content: prompt }
      ]
    });
  } catch (e) {
    log('listingWithLLM → API ERROR', e?.status || '', e?.message || e);
    throw e;
  }

  const refusal = refusalOf(resp);
  if (refusal) throw declined('draft this listing', refusal);
  const choice = resp?.choices?.[0]?.message?.content || '';
  log('listingWithLLM → raw message:', trim(choice));
  log('listingWithLLM → usage:', resp?.usage);
  log('listingWithLLM → meta:', { id: resp?.id, model: resp?.model, timeMs: Date.now() - t0 });

  try {
    const jsonStr = extractJSONBlock(choice);
    const parsed = jsonStr ? JSON.parse(jsonStr) : null;
    log('listingWithLLM → parsed JSON:', parsed);
    return normalizeListingJSON(parsed);
  } catch (e) {
    log('listingWithLLM → parse error. Returning null.', e?.message || e);
    return null;
  }
}
