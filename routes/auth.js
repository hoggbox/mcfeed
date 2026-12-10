const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { isOwner, publicUser } = require('../utils/people');
const { HttpError, asyncHandler } = require('../utils/http');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts, try again in a few minutes' } });

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const sign = (u) => jwt.sign({ id: String(u._id), tv: u.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '30d' });
router.sign = sign;

router.post('/register', limiter, asyncHandler(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!USERNAME_RE.test(username)) throw new HttpError(400, 'Username must be 3-20 letters, numbers or underscores');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email');
  if (password.length < 8 || password.length > 72) throw new HttpError(400, 'Password must be 8-72 characters');

  const isAdmin = isOwner({ email });
  try {
    const user = await User.create({
      username, usernameLower: username.toLowerCase(), email,
      passwordHash: await bcrypt.hash(password, 11),
      role: isAdmin ? 'admin' : 'user'
    });
    res.status(201).json({ token: sign(user), user: publicUser(user) });
  } catch (e) {
    if (e && e.code === 11000) {
      const field = e.keyPattern && e.keyPattern.email ? 'email' : 'username';
      throw new HttpError(409, `That ${field} is already taken`);
    }
    throw e;
  }
}));

router.post('/login', limiter, asyncHandler(async (req, res) => {
  const id = String(req.body.identifier || req.body.email || req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!id || !password) throw new HttpError(400, 'Enter your email/username and password');
  const user = await User.findOne({ $or: [{ email: id }, { usernameLower: id }] }).select('+passwordHash');
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Incorrect login details');
  if (user.banned) throw new HttpError(403, 'Account suspended');
  res.json({ token: sign(user), user: publicUser(user) });
}));

router.get('/me', auth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  res.json({ user: publicUser(user) });
}));

// Register or update FCM device token for push notifications
router.post('/device', auth, asyncHandler(async (req, res) => {
  const token = String(req.body.token || '').trim();
  if (!token || token.length < 20) throw new HttpError(400, 'Invalid device token');
  await User.updateOne(
    { _id: req.user.id },
    { $addToSet: { fcmTokens: token } }
  );
  console.log(`[FCM] Device token registered for user ${req.user.username} (${req.user.id}): ${token.slice(0, 20)}...`);
  res.json({ ok: true });
}));

// Notification preferences
router.put('/preferences', auth, asyncHandler(async (req, res) => {
  const allowed = ['roadblock', 'traffic', 'accident', 'hazard', 'general'];
  const muted = Array.isArray(req.body.mutedCategories)
    ? req.body.mutedCategories.filter(c => allowed.includes(c))
    : [];
  await User.updateOne({ _id: req.user.id }, { $set: { mutedCategories: muted } });
  res.json({ ok: true, mutedCategories: muted });
}));

// Admin: ban / unban
router.post('/users/:id/ban', auth, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only');
  const target = await User.findById(req.params.id);
  if (!target) throw new HttpError(404, 'User not found');
  if (isOwner(target)) throw new HttpError(403, 'The owner cannot be banned');
  target.banned = !target.banned;
  await target.save();
  res.json({ ok: true, banned: target.banned });
}));

module.exports = router;
