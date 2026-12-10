const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, trim: true },
  usernameLower: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  banned: { type: Boolean, default: false },
  realName: { type: String, default: '' },
  nickname: { type: String, default: '' },
  postAs: { type: String, enum: ['username', 'nickname', 'realName'], default: 'username' },
  avatarId: { type: mongoose.Schema.Types.ObjectId, default: null },
  tokenVersion: { type: Number, default: 0 },
  fcmTokens: { type: [String], default: [] },
  mutedCategories: { type: [String], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
