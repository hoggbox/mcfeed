const express = require('express');
const mongoose = require('mongoose');
const { bucket } = require('../utils/media');
const { asyncHandler } = require('../utils/http');

const router = express.Router();

// Public (so <img>, <video> and push-notification images work). Supports Range for video seeking.
router.get('/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const _id = new mongoose.Types.ObjectId(req.params.id);
  const file = await bucket().find({ _id }).next();
  if (!file) return res.status(404).end();

  const size = file.length;
  res.set({
    'Content-Type': (file.metadata && file.metadata.contentType) || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff'
  });
  if (size === 0) return res.end();

  let start = 0, end = size - 1;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (m[1] === '' && m[2] === '')) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    if (m[1] === '') { start = Math.max(size - parseInt(m[2], 10), 0); }
    else { start = parseInt(m[1], 10); if (m[2] !== '') end = Math.min(parseInt(m[2], 10), size - 1); }
    if (start > end || start >= size) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else {
    res.set('Content-Length', size);
  }
  const stream = bucket().openDownloadStream(_id, { start, end: end + 1 });
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}));

module.exports = router;
