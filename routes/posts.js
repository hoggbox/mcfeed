const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { CATEGORIES } = Post;
const { auth } = require('../middleware/auth');
const { HttpError, asyncHandler, requireId, clean, sanitizeRich } = require('../utils/http');
const { validateMedia, uploadBuffer, deleteFile, MAX_VIDEO } = require('../utils/media');
const { toggle, summarize } = require('../utils/reactions');
const { shapePost } = require('../utils/shape');
const { notifyNewPost } = require('../utils/notifications');

const router = express.Router();
router.use(auth);

const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down, you are posting too fast' } });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_VIDEO, files: 4 } });

const canModify = (user, doc) => user.role === 'admin' || String(doc.author) === user.id;

router.get('/', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50);
  const q = { archived: false, hidden: false };
  if (req.query.before) {
    const d = new Date(req.query.before);
    if (isNaN(d)) throw new HttpError(400, 'Invalid "before" date');
    q.createdAt = { $lt: d };
  }
  if (req.query.category && CATEGORIES.includes(req.query.category)) q.category = req.query.category;
  const posts = await Post.find(q).sort({ pinned: -1, createdAt: -1 }).limit(limit + 1).lean();
  const hasMore = posts.length > limit;
  const page = [];
  for (const p of posts.slice(0, limit)) {
    try {
      page.push(shapePost(p, req.user.id));
    } catch (err) {
      console.error('[posts] failed to shape post', p._id, err.message);
    }
  }
  res.json({ posts: page, hasMore, next: hasMore && page.length ? page[page.length - 1].createdAt : null });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const post = await Post.findById(requireId(req.params.id)).lean();
  if (!post) throw new HttpError(404, 'Post not found');
  res.json({ post: shapePost(post, req.user.id) });
}));

router.post('/', writeLimiter, upload.array('media', 4), asyncHandler(async (req, res) => {
  const content = sanitizeRich(req.body.content, 2000);
  const category = CATEGORIES.includes(req.body.category) ? req.body.category : 'general';
  const location = clean(req.body.location, 120);
  const files = validateMedia(req.files);
  if (!content && !files.length) throw new HttpError(400, 'A post needs text or a photo/video');

  const uploaded = [];
  try {
    for (const f of files) {
      const fileId = await uploadBuffer(f.buffer, f.mime);
      uploaded.push({ fileId, type: f.type, mime: f.mime });
    }
    const isAdmin = req.user.role === 'admin';
    const post = await Post.create({
      author: req.user.id, authorName: req.user.name, authorAvatar: req.user.avatarId, authorRole: req.user.role,
      content, category, location, media: uploaded, permanent: isAdmin
    });
    const shaped = shapePost(post, null);
    req.app.get('io').emit('post:new', shaped);
    console.log('[POST] New post created, triggering FCM notify');
    notifyNewPost(shaped).catch(err => console.error('[POST] notifyNewPost failed:', err.message));
    res.status(201).json({ post: shapePost(post, req.user.id) });
  } catch (e) {
    await Promise.all(uploaded.map((m) => deleteFile(m.fileId)));
    throw e;
  }
}));

router.put('/:id', writeLimiter, asyncHandler(async (req, res) => {
  const post = await Post.findById(requireId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found');
  if (!canModify(req.user, post)) throw new HttpError(403, 'Not your post');
  if (post.archived) throw new HttpError(400, 'Archived posts cannot be edited');
  const content = req.body.content !== undefined ? sanitizeRich(req.body.content, 2000) : post.content;
  if (!content && !post.media.length) throw new HttpError(400, 'A post needs text or media');
  post.content = content;
  if (req.body.category && CATEGORIES.includes(req.body.category)) post.category = req.body.category;
  if (req.body.location !== undefined) post.location = clean(req.body.location, 120);
  post.edited = true;
  await post.save();
  req.app.get('io').emit('post:update', shapePost(post, null));
  res.json({ post: shapePost(post, req.user.id) });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const post = await Post.findById(requireId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found');
  if (!canModify(req.user, post)) throw new HttpError(403, 'Not your post');
  await Promise.all(post.media.map((m) => deleteFile(m.fileId)));
  await Comment.deleteMany({ post: post._id });
  await post.deleteOne();
  req.app.get('io').emit('post:delete', { id: String(post._id) });
  res.json({ ok: true });
}));

router.post('/:id/react', asyncHandler(async (req, res) => {
  const id = requireId(req.params.id);
  const reactions = await toggle(Post, id, req.user.id, String(req.body.type || 'like'));
  req.app.get('io').emit('post:reactions', { id, reactions: summarize(reactions, null) });
  res.json({ reactions: summarize(reactions, req.user.id) });
}));

const ALERT_CATS = ['roadblock', 'traffic', 'accident', 'hazard'];
const VOTE_THRESHOLD = 8;

// Loads an active alert post or throws
async function activeAlert(id) {
  const post = await Post.findById(id).select('archived cleared category').lean();
  if (!post) throw new HttpError(404, 'Post not found');
  if (post.archived || post.cleared) throw new HttpError(400, 'Alert is no longer active');
  if (!ALERT_CATS.includes(post.category)) throw new HttpError(400, 'Not an alert post');
}

// Still there? - one vote per user (atomic). 8 votes refresh confirmedAt and reset the count.
router.post('/:id/confirm', asyncHandler(async (req, res) => {
  const id = requireId(req.params.id);
  const uid = new mongoose.Types.ObjectId(req.user.id);
  await activeAlert(id);
  let post = await Post.findOneAndUpdate(
    { _id: id, 'stillThereVotes.user': { $ne: uid } },
    { $push: { stillThereVotes: { user: uid } } },
    { new: true }
  );
  if (!post) { // already voted
    const cur = await Post.findById(id);
    if (!cur) throw new HttpError(404, 'Post not found');
    return res.json({ post: shapePost(cur, req.user.id), already: true });
  }
  if (post.stillThereVotes.length >= VOTE_THRESHOLD) {
    const reset = await Post.findOneAndUpdate(
      { _id: id, [`stillThereVotes.${VOTE_THRESHOLD - 1}`]: { $exists: true } },
      { $set: { confirmedAt: new Date(), stillThereVotes: [] } },
      { new: true }
    );
    if (reset) { post = reset; console.log(`[CONFIRM] Post ${id} extended by ${VOTE_THRESHOLD} unique votes`); }
  }
  req.app.get('io').emit('post:update', shapePost(post, null));
  res.json({ post: shapePost(post, req.user.id) });
}));

// Cleared - one vote per user (atomic). 8 votes mark the alert cleared and archive it.
router.post('/:id/clear', asyncHandler(async (req, res) => {
  const id = requireId(req.params.id);
  const uid = new mongoose.Types.ObjectId(req.user.id);
  await activeAlert(id);
  let post = await Post.findOneAndUpdate(
    { _id: id, 'clearedVotes.user': { $ne: uid } },
    { $push: { clearedVotes: { user: uid } } },
    { new: true }
  );
  if (!post) { // already voted
    const cur = await Post.findById(id);
    if (!cur) throw new HttpError(404, 'Post not found');
    return res.json({ post: shapePost(cur, req.user.id), already: true });
  }
  if (post.clearedVotes.length >= VOTE_THRESHOLD) {
    const done = await Post.findOneAndUpdate(
      { _id: id, cleared: false, [`clearedVotes.${VOTE_THRESHOLD - 1}`]: { $exists: true } },
      { $set: { cleared: true, archived: true, archivedAt: new Date() } },
      { new: true }
    );
    if (done) {
      console.log(`[CLEAR] Post ${id} cleared by ${VOTE_THRESHOLD} unique votes`);
      req.app.get('io').emit('post:delete', { id: String(id) });
      return res.json({ ok: true, cleared: true });
    }
  }
  req.app.get('io').emit('post:update', shapePost(post, null));
  res.json({ post: shapePost(post, req.user.id) });
}));

// Report
router.post('/:id/report', asyncHandler(async (req, res) => {
  const post = await Post.findById(requireId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found');
  if (!post.reports) post.reports = [];
  if (post.reports.some(r => String(r.user) === req.user.id)) {
    return res.json({ ok: true, already: true });
  }
  post.reports.push({ user: req.user.id });
  if (post.reports.length >= 3 && !post.hidden) {
    post.hidden = true;
    console.log(`[REPORT] Post ${post._id} auto-hidden after ${post.reports.length} reports`);
  }
  await post.save();
  if (post.hidden) req.app.get('io').emit('post:delete', { id: String(post._id) });
  res.json({ ok: true, hidden: post.hidden });
}));

// Admin: pin
router.post('/:id/pin', asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Admins only');
  const post = await Post.findById(requireId(req.params.id));
  if (!post) throw new HttpError(404, 'Post not found');
  post.pinned = !post.pinned;
  await post.save();
  req.app.get('io').emit('post:update', shapePost(post, null));
  res.json({ post: shapePost(post, req.user.id) });
}));

module.exports = router;