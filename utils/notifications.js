const admin = require('firebase-admin');
const User = require('../models/User');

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
  if (!initFirebase()) return;
  try {
    const users = await User.find({ fcmTokens: { $exists: true, $ne: [] } }).select('fcmTokens').lean();
    const tokens = [...new Set(users.flatMap(u => u.fcmTokens || []))];
    if (!tokens.length) return;

    const message = {
      notification: { title, body },
      data: { ...data, click_action: 'FLUTTER_NOTIFICATION_CLICK' }, // works for Capacitor too
      tokens
    };

    const response = await admin.messaging().sendEachForMulticast(message);
    // Clean up invalid tokens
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
    }
    console.log(`Push sent to ${tokens.length} devices, ${response.successCount} success`);
  } catch (err) {
    console.error('Push notification error:', err.message);
  }
}

async function notifyNewPost(post) {
  const title = `New ${post.category} alert`;
  const body = post.content ? post.content.slice(0, 120) : 'New post in Milledgeville Connect';
  await sendToAll(title, body, {
    type: 'post',
    postId: String(post.id || post._id),
    category: post.category
  });
}

module.exports = { initFirebase, sendToAll, notifyNewPost };
