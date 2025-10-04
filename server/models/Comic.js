
import mongoose from 'mongoose';

const PricingSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  suggested: Number,
  low: Number,
  mid: Number,
  high: Number,
  confidence: Number,
  factors: [String],
  model: String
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
  userEdits: { type: Object, default: {} },
  condition: { rating: Number, notes: String },
  pricing: [PricingSchema],
  tags: [String],
  status: { type: String, enum: ['new','enriched','priced','ready','listed'], default: 'new' },
  audit: [{ at: Date, field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed }]
}, { timestamps: true });

ComicSchema.index({
  'enriched.title': 'text',
  'enriched.series': 'text',
  'enriched.primaryCharacters': 'text',
  'enriched.summary': 'text',
  'tags': 'text'
});
ComicSchema.index({ createdAt: -1 });
ComicSchema.index({ 'enriched.publisher': 1, 'enriched.coverDate': 1 });

export default mongoose.model('Comic', ComicSchema);
