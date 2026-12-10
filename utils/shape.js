const { summarize } = require('./reactions');
const base = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
const mediaUrl = (id) => `${base()}/media/${id}`;

function shapePost(p, userId) {
  const o = typeof p.toObject === 'function' ? p.toObject() : p;
  return {
    id: String(o._id),
    author: { id: String(o.author), username: o.authorName, role: o.authorRole, avatar: o.authorAvatar ? mediaUrl(o.authorAvatar) : null },
    content: o.content,
    category: o.category,
    location: o.location,
    media: (o.media || []).map((m) => ({ type: m.type, url: mediaUrl(m.fileId) })),
    reactions: summarize(o.reactions, userId),
    commentCount: o.commentCount || 0,
    pinned: !!o.pinned,
    permanent: !!o.permanent,
    archived: !!o.archived,
    confirmedAt: o.confirmedAt || null,
    cleared: !!o.cleared,
    stillThereCount: (o.stillThereVotes || []).length,
    clearedCount: (o.clearedVotes || []).length,
    myStillThere: !!userId && (o.stillThereVotes || []).some((v) => String(v.user) === String(userId)),
    myCleared: !!userId && (o.clearedVotes || []).some((v) => String(v.user) === String(userId)),
    source: o.source,
    edited: !!o.edited,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt
  };
}

function shapeComment(c, userId) {
  const o = typeof c.toObject === 'function' ? c.toObject() : c;
  return {
    id: String(o._id),
    post: String(o.post),
    parent: o.parent ? String(o.parent) : null,
    author: { id: String(o.author), username: o.authorName, role: o.authorRole, avatar: o.authorAvatar ? mediaUrl(o.authorAvatar) : null },
    content: o.content,
    reactions: summarize(o.reactions, userId),
    edited: !!o.edited,
    createdAt: o.createdAt
  };
}
module.exports = { shapePost, shapeComment, mediaUrl, publicBase: base };