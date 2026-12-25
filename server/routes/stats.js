import { Router } from 'express';
import Comic from '../models/Comic.js';

const router = Router();

router.get('/stats', async (_req, res, next) => {
  try {
    const match = { deletedAt: null };

    const [counts, publishers, byPublisher, byYear, byStatus, totals] = await Promise.all([
      Comic.countDocuments(match),
      Comic.distinct('enriched.publisher', match),
      Comic.aggregate([
        { $match: match },
        { $group: { _id: { $cond: [{ $in: [{ $ifNull: ['$enriched.publisher', ''] }, ['']] }, 'Unknown', '$enriched.publisher'] }, count: { $sum: 1 }, value: { $sum: { $ifNull: ['$latestPriceSuggested', 0] } } } },
        { $sort: { count: -1 } },
        { $limit: 20 }
      ]),
      Comic.aggregate([
        { $match: { ...match, 'enriched.coverDate': { $exists: true, $ne: null } } },
        { $project: { year: { $substrCP: ['$enriched.coverDate', 0, 4] } } },
        { $match: { year: { $regex: /^\d{4}$/ } } },
        { $group: { _id: '$year', count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      Comic.aggregate([
        { $match: match },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Comic.aggregate([
        { $match: match },
        { $group: { _id: null, totalValue: { $sum: { $ifNull: ['$latestPriceSuggested', 0] } }, priced: { $sum: { $cond: [{ $ifNull: ['$latestPriceSuggested', false] }, 1, 0] } } } }
      ])
    ]);

    res.json({
      ok: true,
      data: {
        total: counts,
        totalValue: totals[0]?.totalValue || 0,
        priced: totals[0]?.priced || 0,
        // byPublisher holds the 20 biggest; this counts them all.
        publisherCount: publishers.filter(Boolean).length,
        byPublisher,
        byYear,
        byStatus
      }
    });
  } catch (e) { next(e); }
});

export default router;
