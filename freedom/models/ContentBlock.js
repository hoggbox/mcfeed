const mongoose = require('mongoose');

const ContentBlockSchema = new mongoose.Schema({
  section: { type: String, required: true },
  title: { type: String, required: true },
  subtitle: String,
  description: String,
  order: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ContentBlock', ContentBlockSchema);