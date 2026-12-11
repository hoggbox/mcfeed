const express = require('express');
const User = require('../models/User');
const { ensureAdmin } = require('../middleware/auth');
const router = express.Router();

router.use(ensureAdmin);

router.get('/', async (req, res) => {
  const q = req.query.q || '';
  const users = await User.find(q ? { $or: [{ name: new RegExp(q, 'i') }, { email: new RegExp(q, 'i') }] } : {})
    .sort({ createdAt: -1 })
    .limit(100);
  res.render('admin', { users, q, user: req.user });
});

router.post('/role/:id', async (req, res) => {
  await User.findByIdAndUpdate(req.params.id, { role: req.body.role });
  res.redirect('/admin');
});

router.post('/ban/:id', async (req, res) => {
  await User.findByIdAndUpdate(req.params.id, { banned: true });
  res.redirect('/admin');
});

router.post('/unban/:id', async (req, res) => {
  await User.findByIdAndUpdate(req.params.id, { banned: false });
  res.redirect('/admin');
});

router.post('/delete/:id', async (req, res) => {
  if (req.params.id !== String(req.user._id)) await User.findByIdAndDelete(req.params.id);
  res.redirect('/admin');
});

module.exports = router;