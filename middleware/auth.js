const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { HttpError, asyncHandler } = require('../utils/http');

const { isOwner, displayName } = require('../utils/people');

const auth = asyncHandler(async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, 'Login required');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); }
  catch { throw new HttpError(401, 'Session expired, please log in again'); }
  const user = await User.findById(payload.id).select('username email role banned realName nickname postAs avatarId tokenVersion');
  if (!user) throw new HttpError(401, 'Account not found');
  if ((payload.tv || 0) !== (user.tokenVersion || 0)) throw new HttpError(401, 'Session expired, please log in again');
  if (user.banned) throw new HttpError(403, 'Account suspended');
  req.user = { id: String(user._id), username: user.username, role: user.role, name: displayName(user), avatarId: user.avatarId, isOwner: isOwner(user) };
  next();
});

const adminOnly = (req, res, next) =>
  req.user && req.user.role === 'admin' ? next() : next(new HttpError(403, 'Admins only'));

const ownerOnly = (req, res, next) =>
  req.user && req.user.isOwner ? next() : next(new HttpError(403, 'Owner only'));

module.exports = { auth, adminOnly, ownerOnly };
