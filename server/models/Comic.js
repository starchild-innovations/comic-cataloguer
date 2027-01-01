
import mongoose from 'mongoose';

const PricingSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  suggested: Number,
  low: Number,
  mid: Number,
  high: Number,
  confidence: Number,
  factors: [String],
  // What the estimate was for; missing on estimates made by v0.1.21 and earlier.
  condition: Number,
  variant: String,
  model: String
},{ _id: false });

const CompSchema = new mongoose.Schema({
  price: Number,
  date: Date,
  title: String,
  conditionHint: String,
  source: String,
  url: String
},{ _id: false });

const ComicSchema = new mongoose.Schema({
  files: {
    originalPath: String,
    displayPath: String,
    thumbPath: String,
    mime: String,
    width: Number,
    height: Number,
    exif: { type: Object, default: {} }
  },
  fileHash: { type: String, index: { sparse: true } },
  imageHash: { type: String, index: { sparse: true } },
  rawOcrText: String,
  enriched: {
    title: String,
    series: String,
    issueNumber: String,
    publisher: String,
    coverDate: String,
    primaryCharacters: [String],
    variant: { isVariant: Boolean, label: String },
    barcode: String,
    summary: String,
    keywords: [String],
    confidence: Number
  },
  // The AI's latest reading; `enriched` holds it merged with the user's corrections.
  aiEnriched: { type: Object },
  userEdits: { type: Object, default: {} },
  condition: { rating: Number, notes: String },
  pricing: [PricingSchema],
  latestPriceSuggested: Number,
  comps: { type: [CompSchema], default: [] },
  lastCompsAt: Date,
  tags: [String],
  status: { type: String, enum: ['new','enriched','priced','ready','listed'], default: 'new' },
  deletedAt: { type: Date, default: null },
  audit: [{ at: Date, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }]
}, { timestamps: true, minimize: false });

ComicSchema.index({
  'enriched.title': 'text',
  'enriched.series': 'text',
  'enriched.primaryCharacters': 'text',
  'enriched.summary': 'text',
  'tags': 'text'
});
ComicSchema.index({ createdAt: -1 });
ComicSchema.index({ 'enriched.publisher': 1, 'enriched.coverDate': 1 });
ComicSchema.index({ deletedAt: 1 });
ComicSchema.index({ latestPriceSuggested: 1 });

export default mongoose.model('Comic', ComicSchema);
