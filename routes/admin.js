const router = require('express').Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { auth, ownerOnly } = require('../middleware/auth');
const { HttpError, asyncHandler: h, requireId, clean } = require('../utils/http');
const { shapePost, shapeComment } = require('../utils/shape');
const { publicUser, isOwner } = require('../utils/people');
const { syncAuthor, removePost, purgeUser } = require('../utils/accounts');
const { initFirebase, sendToAll } = require('../utils/notifications');

router.use(auth, ownerOnly);
const rx = (q) => new RegExp(String(q || '').slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const FILTERS = {
  reported: { $or: [{ 'reports.0': { $exists: true } }, { hidden: true }] },
  active: { archived: false, hidden: false },
  archived: { archived: true }
};

router.get('/stats', h(async (req, res) => {
  const week = new Date(Date.now() - 7 * 864e5);
  const [users, newUsers, banned, posts, active, reported, comments] = await Promise.all([
    User.countDocuments(), User.countDocuments({ createdAt: { $gte: week } }), User.countDocuments({ banned: true }),
    Post.countDocuments(), Post.countDocuments(FILTERS.active), Post.countDocuments(FILTERS.reported), Comment.countDocuments()
  ]);
  res.json({ Users: users, 'New this week': newUsers, Banned: banned, Posts: posts, 'Live posts': active, Reported: reported, Comments: comments });
}));

router.get('/users', h(async (req, res) => {
  const r = rx(req.query.q);
  const list = await User.find({ $or: [{ username: r }, { email: r }, { realName: r }, { nickname: r }] }).sort({ createdAt: -1 }).limit(100);
  res.json({ users: list.map((u) => ({ ...publicUser(u), banned: u.banned })) });
}));

router.post('/users/:id/:action', h(async (req, res) => {
  const u = await User.findById(requireId(req.params.id));
  if (!u) throw new HttpError(404, 'User not found');
  if (isOwner(u)) throw new HttpError(403, 'Not allowed on the owner account');
  const { action } = req.params;
  if (action === 'delete') { await purgeUser(u, req.app.get('io')); return res.json({ ok: true }); }
  if (action === 'ban') u.banned = !u.banned;
  else if (action === 'role') u.role = u.role === 'admin' ? 'user' : 'admin';
  else if (action === 'reset') {
    const pw = String(req.body.password || '');
    if (pw.length < 8 || pw.length > 72) throw new HttpError(400, 'Password must be 8-72 characters');
    u.passwordHash = await bcrypt.hash(pw, 11);
    u.tokenVersion += 1;
  } else if (action === 'clear') { // remove offensive names or picture
    u.realName = u.nickname = ''; u.postAs = 'username'; u.avatarId = null;
  } else throw new HttpError(404, 'Unknown action');
  await u.save();
  await syncAuthor(u);
  res.json({ ok: true });
}));

router.get('/posts', h(async (req, res) => {
  const q = { $and: [FILTERS[req.query.filter] || {}, { content: rx(req.query.q) }] };
  const list = await Post.find(q).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ posts: list.map((p) => ({ ...shapePost(p, null), hidden: p.hidden, reports: (p.reports || []).length })) });
}));

router.post('/posts/:id/:action', h(async (req, res) => {
  const p = await Post.findById(requireId(req.params.id));
  if (!p) throw new HttpError(404, 'Post not found');
  const io = req.app.get('io');
  const { action } = req.params;
  if (action === 'delete') { await removePost(p, io); return res.json({ ok: true }); }
  if (action === 'pin') p.pinned = !p.pinned;
  else if (action === 'hide') p.hidden = true;
  else if (action === 'restore') { p.hidden = false; p.reports = []; }
  else if (action === 'archive') { p.archived = true; p.archivedAt = new Date(); }
  else if (action === 'unarchive') { p.archived = false; p.cleared = false; p.clearedVotes = []; p.confirmedAt = new Date(); }
  else throw new HttpError(404, 'Unknown action');
  await p.save();
  const gone = p.hidden || p.archived;
  io.emit(gone ? 'post:delete' : 'post:update', gone ? { id: String(p._id) } : shapePost(p, null));
  res.json({ ok: true });
}));

router.get('/comments', h(async (req, res) => {
  const list = await Comment.find({ content: rx(req.query.q) }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ comments: list.map((c) => shapeComment(c, null)) });
}));

router.post('/broadcast', h(async (req, res) => {
  const title = clean(req.body.title, 80), body = clean(req.body.body, 200);
  if (!title || !body) throw new HttpError(400, 'Title and message are required');
  if (!initFirebase()) throw new HttpError(400, 'Push notifications are not configured on the server');
  await sendToAll(title, body, { type: 'broadcast' });
  res.json({ ok: true });
}));
module.exports = router;
