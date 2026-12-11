const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const News = require('../models/News');
const Comment = require('../models/Comment');
const { ensurePoster, ensureModerator } = require('../middleware/auth');
const router = express.Router();

const upload = multer({ dest: 'uploads/' });

async function compressImage(filePath) {
  const output = filePath + '-compressed.jpg';
  await sharp(filePath)
    .resize(1200, 800, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 75 })
    .toFile(output);
  fs.unlinkSync(filePath);
  return output;
}

router.get('/manage', ensurePoster, async (req, res) => {
  const news = await News.find().sort({ createdAt: -1 }).populate('author', 'name');
  res.render('news-manage', { news, user: req.user });
});

router.get('/', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 6;
  const skip = (page - 1) * limit;
  const sort = req.query.sort === 'oldest' ? 1 : -1;
  const [news, total] = await Promise.all([
    News.find({ published: true }).sort({ createdAt: sort }).skip(skip).limit(limit).populate('author', 'name'),
    News.countDocuments({ published: true })
  ]);
  res.json({ news, page, totalPages: Math.ceil(total / limit), total });
});

router.get('/:id', async (req, res) => {
  const item = await News.findById(req.params.id).populate('author', 'name');
  if (!item) return res.status(404).json({ error: 'Not found' });
  const comments = await Comment.find({ news: item._id, parent: null }).populate('author', 'name').sort({ createdAt: -1 });
  const replies = await Comment.find({ news: item._id, parent: { $ne: null } }).populate('author', 'name');
  res.json({ news: item, comments, replies });
});

router.post('/', ensurePoster, upload.single('image'), async (req, res) => {
  let imagePath = null;
  if (req.file) {
    const compressed = await compressImage(req.file.path);
    imagePath = '/uploads/' + path.basename(compressed);
  }
  const item = new News({
    title: req.body.title,
    content: req.body.content,
    excerpt: req.body.excerpt || req.body.content.substring(0, 160),
    image: imagePath,
    author: req.user._id
  });
  await item.save();
  res.redirect('/news/manage');
});

router.post('/delete/:id', ensurePoster, async (req, res) => {
  const item = await News.findById(req.params.id);
  if (!item) return res.redirect('/news/manage');
  const canDelete = String(item.author) === String(req.user._id) ||
    ['moderator', 'admin'].includes(req.user.role) ||
    req.user.email === 'imhoggbox@gmail.com';
  if (!canDelete) return res.status(403).send('Not allowed');
  if (item.image) {
    const full = path.join(__dirname, '..', 'public', item.image);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }
  await News.findByIdAndDelete(req.params.id);
  await Comment.deleteMany({ news: req.params.id });
  res.redirect('/news/manage');
});

router.post('/:id/comment', async (req, res) => {
  if (!req.isAuthenticated()) return res.status(401).json({ error: 'Login required' });
  if (req.user.banned) return res.status(403).json({ error: 'Banned' });
  const comment = new Comment({
    news: req.params.id,
    author: req.user._id,
    content: req.body.content,
    parent: req.body.parent || null
  });
  await comment.save();
  res.json({ success: true });
});

router.post('/comment/delete/:id', async (req, res) => {
  if (!req.isAuthenticated()) return res.status(401).json({ error: 'Login required' });
  const comment = await Comment.findById(req.params.id);
  if (!comment) return res.status(404).json({ error: 'Not found' });
  const canDelete = String(comment.author) === String(req.user._id) ||
    ['moderator', 'admin'].includes(req.user.role) ||
    req.user.email === 'imhoggbox@gmail.com';
  if (!canDelete) return res.status(403).json({ error: 'Not allowed' });
  await Comment.deleteMany({ $or: [{ _id: comment._id }, { parent: comment._id }] });
  res.json({ success: true });
});

module.exports = router;