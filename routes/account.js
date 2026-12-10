const router = require('express').Router();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { auth } = require('../middleware/auth');
const { HttpError, asyncHandler: h, clean } = require('../utils/http');
const { sniff, uploadBuffer, deleteFile } = require('../utils/media');
const { publicUser } = require('../utils/people');
const { syncAuthor, purgeUser } = require('../utils/accounts');
const { sign } = require('./auth');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: { error: 'Too many attempts, try again later' } });
router.use(auth);
const me = (req) => User.findById(req.user.id).select('+passwordHash');
async function checkPassword(u, pw) {
  // 400, not 401, so a typo doesn't log anyone out
  if (!(await bcrypt.compare(String(pw || ''), u.passwordHash))) throw new HttpError(400, 'Current password is wrong');
}

router.put('/profile', h(async (req, res) => {
  const u = await me(req);
  u.realName = clean(req.body.realName, 60);
  u.nickname = clean(req.body.nickname, 30);
  u.postAs = ['nickname', 'realName'].includes(req.body.postAs) ? req.body.postAs : 'username';
  if (u.postAs !== 'username' && !u[u.postAs]) throw new HttpError(400, 'Fill in that name before posting under it');
  for (const name of [u.nickname, u.realName].filter(Boolean)) {
    const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const or = [{ usernameLower: name.toLowerCase() }, { nickname: re }];
    if (name === u.nickname) or.push({ realName: re });
    if (await User.exists({ _id: { $ne: u._id }, $or: or })) throw new HttpError(409, `"${name}" is already used by someone else`);
  }
  await u.save();
  await syncAuthor(u);
  res.json({ user: publicUser(u) });
}));

async function setAvatar(req, id) {
  const u = await me(req);
  const old = u.avatarId;
  u.avatarId = id;
  await u.save();
  await syncAuthor(u);
  if (old) await deleteFile(old);
  return { user: publicUser(u) };
}
router.post('/avatar', limiter, upload.single('avatar'), h(async (req, res) => {
  const mime = req.file && sniff(req.file.buffer);
  if (!mime || !mime.startsWith('image/')) throw new HttpError(400, 'Choose a JPG, PNG, GIF or WEBP image');
  res.json(await setAvatar(req, await uploadBuffer(req.file.buffer, mime)));
}));
router.delete('/avatar', h(async (req, res) => res.json(await setAvatar(req, null))));

router.put('/password', limiter, h(async (req, res) => {
  const u = await me(req);
  await checkPassword(u, req.body.current);
  const pw = String(req.body.password || '');
  if (pw.length < 8 || pw.length > 72) throw new HttpError(400, 'Password must be 8-72 characters');
  u.passwordHash = await bcrypt.hash(pw, 11);
  u.tokenVersion += 1; // signs out other devices
  await u.save();
  res.json({ token: sign(u) });
}));

router.delete('/', limiter, h(async (req, res) => {
  if (req.user.isOwner) throw new HttpError(400, 'The owner account cannot be deleted');
  const u = await me(req);
  await checkPassword(u, req.body.password);
  await purgeUser(u, req.app.get('io'));
  res.json({ ok: true });
}));
module.exports = router;
