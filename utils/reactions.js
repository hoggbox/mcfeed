const { HttpError } = require('./http');
const TYPES = ['like', 'love', 'haha', 'wow', 'sad', 'angry'];

function summarize(reactions = [], userId) {
  const counts = {};
  let mine = null;
  for (const r of reactions) {
    counts[r.type] = (counts[r.type] || 0) + 1;
    if (userId && String(r.user) === String(userId)) mine = r.type;
  }
  return { counts, total: reactions.length, mine };
}

// Same type again = remove. Different type = switch. One reaction per user.
async function toggle(Model, id, userId, type) {
  if (!TYPES.includes(type)) throw new HttpError(400, 'Invalid reaction');
  const doc = await Model.findById(id).select('reactions');
  if (!doc) throw new HttpError(404, 'Not found');
  const existing = doc.reactions.find((r) => String(r.user) === String(userId));
  await Model.updateOne({ _id: id }, { $pull: { reactions: { user: userId } } });
  if (!existing || existing.type !== type) {
    await Model.updateOne({ _id: id }, { $push: { reactions: { user: userId, type } } });
  }
  const fresh = await Model.findById(id).select('reactions');
  return fresh ? fresh.reactions : [];
}
module.exports = { TYPES, summarize, toggle };
