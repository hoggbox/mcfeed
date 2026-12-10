const express = require('express');
const rateLimit = require('express-rate-limit');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { auth } = require('../middleware/auth');
const { HttpError, asyncHandler, requireId, clean, sanitizeRich } = require('../utils/http');
const { toggle, summarize } = require('../utils/reactions');
const { shapeComment } = require('../utils/shape');

const router = express.Router();
router.use(auth);

const writeLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Slow down, you are commenting too fast' } });
const canModify = (user, c) => user.role === 'admin' || String(c.author) === user.id;

// List comments for a post, threaded (replies nested one level under their parent)
router.get('/posts/:id/comments', asyncHandler(async (req, res) => {
  const postId = requireId(req.params.id);
  const all = await Comment.find({ post: postId }).sort({ createdAt: 1 }).limit(1000).lean();
  const replies = {};
  const top = [];
  for (const c of all) {
    const s = shapeComment(c, req.user.id);
    if (!c.parent) top.push(s);
    else (replies[s.parent] = replies[s.parent] || []).push(s);
  }
  top.forEach((t) => { t.replies = replies[t.id] || []; });
  const sort = req.query.sort;
  if (sort === 'newest') top.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  else if (sort === 'top') top.sort((a, b) => b.reactions.total - a.reactions.total || new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ comments: top, total: all.length });
}));

router.post('/posts/:id/comments', writeLimiter, asyncHandler(async (req, res) => {
  const postId = requireId(req.params.id);
  const content = sanitizeRich(req.body.content, 1000);
  if (!content) throw new HttpError(400, 'Comment cannot be empty');
  const post = await Post.findById(postId).select('archived');
  if (!post) throw new HttpError(404, 'Post not found');
  if (post.archived) throw new HttpError(400, 'Comments are closed on archived posts');

  let parent = null;
  if (req.body.parent) {
    const p = await Comment.findById(requireId(req.body.parent, 'parent')).select('post parent');
    if (!p || String(p.post) !== String(postId)) throw new HttpError(400, 'Invalid parent comment');
    parent = p.parent || p._id;   // replies to replies attach to the top-level comment
  }
  const comment = await Comment.create({
    post: postId, parent, author: req.user.id, authorName: req.user.name, authorAvatar: req.user.avatarId,
    authorRole: req.user.role, content
  });
  const updated = await Post.findByIdAndUpdate(postId, { $inc: { commentCount: 1 } }, { new: true }).select('commentCount');
  const io = req.app.get('io');
  io.emit('comment:new', { comment: shapeComment(comment, null), commentCount: updated ? updated.commentCount : 0 });
  res.status(201).json({ comment: shapeComment(comment, req.user.id) });
}));

router.put('/comments/:id', writeLimiter, asyncHandler(async (req, res) => {
  const c = await Comment.findById(requireId(req.params.id));
  if (!c) throw new HttpError(404, 'Comment not found');
  if (!canModify(req.user, c)) throw new HttpError(403, 'Not your comment');
  const content = sanitizeRich(req.body.content, 1000);
  if (!content) throw new HttpError(400, 'Comment cannot be empty');
  c.content = content;
  c.edited = true;
  await c.save();
  req.app.get('io').emit('comment:update', shapeComment(c, null));
  res.json({ comment: shapeComment(c, req.user.id) });
}));

router.delete('/comments/:id', asyncHandler(async (req, res) => {
  const c = await Comment.findById(requireId(req.params.id));
  if (!c) throw new HttpError(404, 'Comment not found');
  if (!canModify(req.user, c)) throw new HttpError(403, 'Not your comment');
  let removed = 1;
  if (!c.parent) {
    const r = await Comment.deleteMany({ parent: c._id });
    removed += r.deletedCount || 0;
  }
  await c.deleteOne();
  const updated = await Post.findOneAndUpdate({ _id: c.post, commentCount: { $gte: removed } },
    { $inc: { commentCount: -removed } }, { new: true }).select('commentCount');
  req.app.get('io').emit('comment:delete', { id: String(c._id), post: String(c.post), commentCount: updated ? updated.commentCount : 0 });
  res.json({ ok: true });
}));

router.post('/comments/:id/react', asyncHandler(async (req, res) => {
  const id = requireId(req.params.id);
  const reactions = await toggle(Comment, id, req.user.id, String(req.body.type || 'like'));
  req.app.get('io').emit('comment:reactions', { id, reactions: summarize(reactions, null) });
  res.json({ reactions: summarize(reactions, req.user.id) });
}));

module.exports = router;
