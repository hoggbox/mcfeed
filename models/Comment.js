const mongoose = require('mongoose');
const { TYPES } = require('../utils/reactions');

const reactionSchema = new mongoose.Schema(
  { user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, type: { type: String, enum: TYPES, required: true } },
  { _id: false }
);

const commentSchema = new mongoose.Schema({
  post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true },
  parent: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authorName: { type: String, required: true },
  authorAvatar: { type: mongoose.Schema.Types.ObjectId, default: null },
  authorRole: { type: String, enum: ['user', 'admin'], default: 'user' },
  content: { type: String, required: true, maxlength: 1000 },
  reactions: { type: [reactionSchema], default: [] },
  edited: { type: Boolean, default: false }
}, { timestamps: true });

commentSchema.index({ post: 1, createdAt: 1 });

module.exports = mongoose.model('Comment', commentSchema);
