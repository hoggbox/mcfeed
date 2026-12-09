const crypto = require('crypto');
const mongoose = require('mongoose');
const { HttpError } = require('./http');

const MAX_IMAGE = (parseFloat(process.env.MAX_IMAGE_MB) || 8) * 1024 * 1024;
const MAX_VIDEO = (parseFloat(process.env.MAX_VIDEO_MB) || 50) * 1024 * 1024;
const EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm'
};

let _bucket;
function bucket() {
  if (!_bucket) _bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'media' });
  return _bucket;
}

// Detect the real file type from its bytes (never trust the client's mimetype)
function sniff(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12);
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1', 'avif'].includes(brand)) return null; // photo formats, not video
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}

// Rules: either ONE video, or up to 4 images. Size limits per type.
function validateMedia(files) {
  if (!files || !files.length) return [];
  const out = files.map((f) => {
    const mime = sniff(f.buffer);
    if (!mime) throw new HttpError(400, `${f.originalname}: unsupported or corrupt file`);
    const type = mime.startsWith('video/') ? 'video' : 'image';
    const max = type === 'video' ? MAX_VIDEO : MAX_IMAGE;
    if (f.size > max) throw new HttpError(413, `${f.originalname}: too large (max ${Math.round(max / 1048576)} MB)`);
    return { buffer: f.buffer, mime, type };
  });
  const videos = out.filter((o) => o.type === 'video').length;
  if (videos > 1 || (videos === 1 && out.length > 1)) {
    throw new HttpError(400, 'Attach either one video or up to 4 images');
  }
  return out;
}

function uploadBuffer(buffer, mime) {
  return new Promise((resolve, reject) => {
    const name = `${crypto.randomBytes(12).toString('hex')}.${EXT[mime]}`;
    const s = bucket().openUploadStream(name, { metadata: { contentType: mime } });
    s.on('error', reject);
    s.on('finish', () => resolve(s.id));
    s.end(buffer);
  });
}

async function deleteFile(id) {
  try { await bucket().delete(new mongoose.Types.ObjectId(String(id))); } catch (_) { /* already gone */ }
}

module.exports = { bucket, sniff, validateMedia, uploadBuffer, deleteFile, MAX_IMAGE, MAX_VIDEO };
