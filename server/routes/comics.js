import { Router } from 'express';
import path from 'node:path';
import fsp from 'node:fs/promises';
import Comic from '../models/Comic.js';
import { diffEdits, mergeEdits, identityChanged, IDENTITY_FIELDS } from '../lib/edits.js';
import { searchConditions, escapeRegex } from '../lib/search.js';

const AUDIT_CAP = 200;
const IMAGE_DIR = path.resolve(process.env.IMAGE_DIR || './data/images');

const router = Router();

// Each order ends with _id: comics that tie on the rest would otherwise come back in
// any order, so one could show on two pages and another on none.
export const SORTS = {
  recent:     { createdAt: -1, _id: -1 },
  oldest:     { createdAt: 1, _id: 1 },
  priceDesc:  { latestPriceSuggested: -1, createdAt: -1, _id: -1 },
  priceAsc:   { latestPriceSuggested: 1, createdAt: -1, _id: -1 },
  publisher:  { 'enriched.publisher': 1, 'enriched.series': 1, _id: 1 },
  yearAsc:    { 'enriched.coverDate': 1, _id: 1 },
  yearDesc:   { 'enriched.coverDate': -1, _id: -1 },
};

// These orders would start with the comics that have no price, date or publisher.
const BLANKS_LAST = { priceAsc: 'latestPriceSuggested', yearAsc: 'enriched.coverDate', publisher: 'enriched.publisher' };

// The aggregation steps for such an order, or null when a plain sort does.
export function blanksLast(name) {
  const field = Object.prototype.hasOwnProperty.call(BLANKS_LAST, name) && BLANKS_LAST[name];
  if (!field) return null;
  return [
    { $addFields: { _blank: { $in: [{ $ifNull: [`$${field}`, ''] }, ['']] } } },
    { $sort: { _blank: 1, ...SORTS[name] } }
  ];
}

// Low confidence, except where the user has already said which comic it is. A blank
// is not such a correction (older versions could save blanks over a reading).
export function needsReviewFilter() {
  return {
    'enriched.confidence': { $lt: 0.6 },
    ...Object.fromEntries(IDENTITY_FIELDS.map(f => [`userEdits.${f}`, { $in: [null, '', []] }]))
  };
}

router.get('/comics', async (req, res, next) => {
  try {
    const {
      q, publisher, yearMin, yearMax, characters, status,
      hasPricing, needsReview, missingData,
      includeDeleted,
      sort = 'recent',
      page = 1, limit = 40
    } = req.query;

    const filter = {};
    if (!truthy(includeDeleted)) filter.deletedAt = null;
    // "Marvel" finds "Marvel Comics" too, in any case.
    if (publisher) filter['enriched.publisher'] = { $regex: '^' + escapeRegex(String(publisher).trim()), $options: 'i' };
    if (status) filter.status = status;

    if (yearMin || yearMax) {
      const minN = yearMin ? parseInt(yearMin, 10) : 0;
      const maxN = yearMax ? parseInt(yearMax, 10) : 9999;
      const min = String(Number.isFinite(minN) ? minN : 0).padStart(4, '0');
      const max = String(Number.isFinite(maxN) ? maxN : 9999).padStart(4, '0');
      filter['enriched.coverDate'] = { $gte: min, $lte: `${max}-12-31` };
    }

    if (characters) {
      const arr = Array.isArray(characters) ? characters : String(characters).split(',');
      // The whole name, in any case: "batman" finds Batman.
      const names = arr.map(s => String(s).trim()).filter(Boolean);
      if (names.length) filter['enriched.primaryCharacters'] = { $in: names.map(s => new RegExp(`^\\s*${escapeRegex(s)}\\s*$`, 'i')) };
    }

    if (truthy(hasPricing)) filter.latestPriceSuggested = { $exists: true, $ne: null };
    if (truthy(needsReview)) Object.assign(filter, needsReviewFilter());
    if (truthy(missingData)) {
      const missingClause = { $or: [
        { 'enriched.title': { $in: [null, ''] } },
        { 'enriched.title': { $exists: false } }
      ] };
      filter.$and = (filter.$and || []).concat([missingClause]);
    }

    const searched = await searchConditions(q, async (text) =>
      (await Comic.find({ $text: { $search: text } }, { _id: 1 }).lean()).map(d => d._id));
    if (searched.length) filter.$and = (filter.$and || []).concat(searched);

    const sortSpec = SORTS[String(sort)] || SORTS.recent;
    const skip = (Number(page) - 1) * Number(limit);
    const ordered = blanksLast(String(sort));

    const [data, total] = await Promise.all([
      ordered
        ? Comic.aggregate([{ $match: filter }, ...ordered, { $skip: skip }, { $limit: Number(limit) }, { $project: { _blank: 0 } }])
        : Comic.find(filter).sort(sortSpec).skip(skip).limit(Number(limit)),
      Comic.countDocuments(filter)
    ]);

    res.json({ ok: true, data, meta: { total, page: Number(page), limit: Number(limit) } });
  } catch (e) { next(e); }
});

router.get('/comics/publishers', async (_req, res, next) => {
  try {
    const list = await Comic.distinct('enriched.publisher', { deletedAt: null });
    res.json({ ok: true, data: list.filter(Boolean).sort() });
  } catch (e) { next(e); }
});

router.get('/comics/:id', async (req, res, next) => {
  try {
    const data = await Comic.findById(req.params.id);
    if (!data) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data });
  } catch (e) { next(e); }
});

router.patch('/comics/:id', async (req, res, next) => {
  try {
    // `enriched` is derived (the AI's reading plus userEdits), so it isn't set directly.
    const allowed = ['userEdits','condition','tags','status'];
    const input = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)));

    const rating = Number(input.condition?.rating ?? 1);
    if (rating < 1 || rating > 10) {
      return res.status(400).json({ ok: false, error: 'Not saved: the condition must be from 1 to 10.' });
    }

    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });

    const before = doc.toObject();
    for (const [k, v] of Object.entries(input)) {
      if (k === 'userEdits') continue;
      if (sameValue(before[k], v)) continue;
      doc.set(k, v);
      doc.audit.push({ at: new Date(), field: k, from: before[k], to: v });
    }
    if (input.userEdits && typeof input.userEdits === 'object') {
      // Keep only real corrections, and show, search and price by them.
      const ai = before.aiEnriched ?? before.enriched ?? {};
      const edits = diffEdits(input.userEdits, ai, before.userEdits || {});
      if (!sameValue(before.userEdits || {}, edits)) {
        doc.audit.push({ at: new Date(), field: 'userEdits', from: before.userEdits, to: edits });
      }
      doc.aiEnriched = ai;
      doc.userEdits = edits;
      doc.enriched = mergeEdits(ai, edits);
      // The saved price was estimated for the comic as it was read before this
      // correction, so it no longer counts on the card, in sorting or in the totals.
      // The estimates themselves stay in the pricing history.
      if (identityChanged(before.userEdits || {}, edits) && before.latestPriceSuggested != null) {
        doc.audit.push({ at: new Date(), field: 'latestPriceSuggested', from: before.latestPriceSuggested, to: null });
        doc.latestPriceSuggested = undefined;
        if (doc.status === 'priced') doc.status = 'enriched';
      }
    }
    // Cap audit trail to last AUDIT_CAP entries
    if (doc.audit.length > AUDIT_CAP) {
      doc.audit = doc.audit.slice(-AUDIT_CAP);
    }
    await doc.save();
    res.json({ ok: true, data: doc });
  } catch (e) { next(e); }
});

// Soft-delete: marks deletedAt; reversible via /restore
router.delete('/comics/:id', async (req, res, next) => {
  try {
    const hard = truthy(req.query.hard);
    if (hard) {
      const doc = await Comic.findByIdAndDelete(req.params.id);
      if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
      await removeImageDir(String(doc._id));
      return res.json({ ok: true, data: doc._id });
    }
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    doc.deletedAt = new Date();
    await doc.save();
    res.json({ ok: true, data: doc._id });
  } catch (e) { next(e); }
});

async function removeImageDir(id) {
  const dir = path.join(IMAGE_DIR, id);
  const resolved = path.resolve(dir);
  if (!resolved.startsWith(IMAGE_DIR)) return; // traversal guard
  try { await fsp.rm(resolved, { recursive: true, force: true }); } catch {}
}

router.post('/comics/:id/restore', async (req, res, next) => {
  try {
    const doc = await Comic.findById(req.params.id);
    if (!doc) return res.status(404).json({ ok: false, error: 'Not found' });
    doc.deletedAt = null;
    await doc.save();
    res.json({ ok: true, data: doc._id });
  } catch (e) { next(e); }
});

router.post('/comics/bulk-delete', async (req, res, next) => {
  try {
    const { ids = [] } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ ok: false, error: 'No ids' });
    const r = await Comic.updateMany(
      { _id: { $in: ids }, deletedAt: null },
      { $set: { deletedAt: new Date() } }
    );
    res.json({ ok: true, data: { matched: r.matchedCount, modified: r.modifiedCount } });
  } catch (e) { next(e); }
});

function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function truthy(v) {
  if (v === true) return true;
  if (typeof v === 'string') return /^(1|true|yes|on)$/i.test(v);
  return false;
}

export default router;
