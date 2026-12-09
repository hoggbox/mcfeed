const mongoose = require('mongoose');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function requireId(id, label = 'id') {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `Invalid ${label}`);
  return id;
}
function clean(str, max) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, max);
}
module.exports = { HttpError, asyncHandler, requireId, clean };
