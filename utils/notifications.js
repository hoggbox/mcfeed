const admin = require('firebase-admin');
const User = require('../models/User');
const { publicBase } = require('./shape');

let initialized = false;

function initFirebase() {
  if (initialized) return true;
  try {
    // Prefer a service account JSON file, or a JSON string in env
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      admin.initializeApp({
        credential: admin.credential.applicationDefault()
      });
    } else {
      console.warn('Firebase not configured — push notifications disabled. Set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS');
      return false;
    }
    initialized = true;
    console.log('Firebase Admin initialized for push notifications');
    return true;
  } catch (err) {
    console.error('Firebase init failed:', err.message);
    return false;
  }
}

async function sendToAll(title, body, data = {}) {
  if (!initFirebase()) {
    console.log('[FCM] Firebase not initialized — skipping push');
    return;
  }
  try {
    const users = await User.find({ fcmTokens: { $exists: true, $ne: [] } }).select('username fcmTokens').lean();
    const tokens = [...new Set(users.flatMap(u => u.fcmTokens || []))];
    if (!tokens.length) {
      console.log('[FCM] No device tokens registered — nothing to send');
      return;
    }

    console.log(`[FCM] Sending "${title}" to ${tokens.length} device(s)`);

    const message = {
      notification: { title, body },
      data: { ...data, click_action: 'FLUTTER_NOTIFICATION_CLICK' },
      tokens
    };
    if (data.imageUrl) {
      message.notification.imageUrl = data.imageUrl;
      message.android = { priority: 'high', notification: { imageUrl: data.imageUrl } };
    }

    const response = await admin.messaging().sendEachForMulticast(message);

    const invalid = [];
    response.responses.forEach((r, i) => {
      if (!r.success && r.error && (r.error.code === 'messaging/invalid-registration-token' || r.error.code === 'messaging/registration-token-not-registered')) {
        invalid.push(tokens[i]);
      }
    });
    if (invalid.length) {
      await User.updateMany(
        { fcmTokens: { $in: invalid } },
        { $pull: { fcmTokens: { $in: invalid } } }
      );
      console.log(`[FCM] Removed ${invalid.length} invalid token(s)`);
    }
    console.log(`[FCM] Push complete: ${response.successCount} success, ${response.failureCount} failed`);
  } catch (err) {
    console.error('[FCM] Push notification error:', err.message);
  }
}

async function notifyNewPost(post) {
  const title = `New ${post.category} alert`;
  let body = 'New post in Milledgeville Connect';
  if (post.content) {
    // Strip HTML tags so FCM shows plain text, not <b> etc.
    const plain = post.content.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    body = plain.length > 60 ? plain.slice(0, 57) + '... See more' : plain + ' See more';
  }

  const data = {
    type: 'post',
    postId: String(post.id || post._id),
    category: post.category || 'general'
  };

  // Include first image if present (must be absolute public HTTPS URL for FCM)
  if (post.media && post.media.length && post.media[0].type === 'image' && post.media[0].url) {
    let img = post.media[0].url;
    if (img.startsWith('/')) {
      img = publicBase() + img;
    }
    if (img.startsWith('https://')) {
      data.imageUrl = img;
    } else {
      console.warn('[FCM] Image skipped, URL is not absolute https. Set PUBLIC_URL. Got:', img);
    }
  }

  await sendToAll(title, body, data);
}

module.exports = { initFirebase, sendToAll, notifyNewPost };
