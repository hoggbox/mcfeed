const mongoose = require('mongoose');
const { TYPES } = require('../utils/reactions');

const CATEGORIES = ['roadblock', 'traffic', 'accident', 'hazard', 'general'];

const reactionSchema = new mongoose.Schema(
  { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, type: { type: String, enum: TYPES, required: true } },
  { _id: false }
);
const mediaSchema = new mongoose.Schema(
  { fileId: { type: mongoose.Schema.Types.ObjectId, required: true }, type: { type: String, enum: ['image', 'video'], required: true }, mime: String },
  { _id: false }
);

const voteSchema = new mongoose.Schema(
  { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, at: { type: Date, default: Date.now } },
  { _id: false }
);

const postSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authorName: { type: String, required: true },
  authorAvatar: { type: mongoose.Schema.Types.ObjectId, default: null },
  authorRole: { type: String, enum: ['user', 'admin'], default: 'user' },
  content: { type: String, default: '', maxlength: 2000 },
  category: { type: String, enum: CATEGORIES, default: 'general' },
  location: { type: String, default: '', maxlength: 120 },
  media: { type: [mediaSchema], default: [] },
  reactions: { type: [reactionSchema], default: [] },
  commentCount: { type: Number, default: 0, min: 0 },
  edited: { type: Boolean, default: false },
  // Fields reserved for the archive / admin / relay steps coming next
  pinned: { type: Boolean, default: false },
  permanent: { type: Boolean, default: false },
  archived: { type: Boolean, default: false },
  archivedAt: Date,
  confirmedAt: Date,
  cleared: { type: Boolean, default: false },
  stillThereVotes: { type: [voteSchema], default: [] },
  clearedVotes: { type: [voteSchema], default: [] },
  reports: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }],
  hidden: { type: Boolean, default: false },
  source: { type: String, enum: ['user', 'relay'], default: 'user' },
  externalId: { type: String, index: { unique: true, sparse: true } }
}, { timestamps: true });

postSchema.index({ archived: 1, createdAt: -1 });

module.exports = mongoose.model('Post', postSchema);
module.exports.CATEGORIES = CATEGORIES;