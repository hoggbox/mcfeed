const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { HttpError, asyncHandler } = require('../utils/http');

const auth = asyncHandler(async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, 'Login required');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); }
  catch { throw new HttpError(401, 'Session expired, please log in again'); }
  const user = await User.findById(payload.id).select('username role banned');
  if (!user) throw new HttpError(401, 'Account not found');
  if (user.banned) throw new HttpError(403, 'Account suspended');
  req.user = { id: String(user._id), username: user.username, role: user.role };
  next();
});

const adminOnly = (req, res, next) =>
  req.user && req.user.role === 'admin' ? next() : next(new HttpError(403, 'Admins only'));

module.exports = { auth, adminOnly };
