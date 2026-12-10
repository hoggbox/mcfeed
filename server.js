require('dotenv').config();
console.log('ENV CHECK - PORT:', process.env.PORT);
console.log('ENV CHECK - MONGODB_URI starts with:', (process.env.MONGODB_URI || '').slice(0, 30));
console.log('ENV CHECK - GOOGLE_APPLICATION_CREDENTIALS:', process.env.GOOGLE_APPLICATION_CREDENTIALS);

const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const helmet = require('helmet');
const cors = require('cors');
const multer = require('multer');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

for (const k of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[k]) { console.error(`Missing required env var: ${k}`); process.exit(1); }
}

const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
const corsOpts = { origin: origins.length ? origins : true };

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, { cors: corsOpts, maxHttpBufferSize: 1e5 });
app.set('io', io);

io.use((socket, next) => {
  try {
    const p = jwt.verify(socket.handshake.auth && socket.handshake.auth.token, process.env.JWT_SECRET);
    socket.userId = p.id;
    next();
  } catch { next(new Error('unauthorized')); }
});

app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors(corsOpts));
app.use(express.json({ limit: '100kb' }));
app.use(express.static('public'));

app.get('/health', (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));
app.use('/media', require('./routes/media'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/account', require('./routes/account'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/posts', require('./routes/posts'));
app.use('/api', require('./routes/comments'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File too large'
      : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Too many files (max 4 images or 1 video)'
      : 'Upload error';
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: msg });
  }
  const status = err.status && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.message });
});

const { initFirebase } = require('./utils/notifications');
initFirebase();

// Auto-archive stale alerts (roadblock/traffic/accident/hazard after 6 hours, skip permanent and general)
const Post = require('./models/Post');
const ARCHIVE_HOURS = 6;
setInterval(async () => {
  try {
    const cutoff = new Date(Date.now() - ARCHIVE_HOURS * 60 * 60 * 1000);
    const result = await Post.updateMany(
      {
        archived: false,
        permanent: false,
        category: { $in: ['roadblock', 'traffic', 'accident', 'hazard'] },
        $or: [
          { confirmedAt: { $lt: cutoff } },
          { confirmedAt: null, createdAt: { $lt: cutoff } }
        ]
      },
      { $set: { archived: true, archivedAt: new Date() } }
    );
    if (result.modifiedCount) console.log(`[ARCHIVE] Archived ${result.modifiedCount} stale alerts`);
  } catch (err) {
    console.error('[ARCHIVE] Error:', err.message);
  }
}, 15 * 60 * 1000); // every 15 minutes

const PORT = process.env.PORT || 3000;
mongoose.connect(process.env.MONGODB_URI)
  .then(() => require('./models/User').updateOne({ email: require('./utils/people').OWNER }, { role: 'admin', banned: false }))
  .then(() => server.listen(PORT, () => console.log(`MC feed listening on ${PORT}`)))
  .catch((e) => { 
    console.error('MongoDB connection failed:', e.message);
    console.error('Full error:', e);
    process.exit(1); 
  });

process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));
