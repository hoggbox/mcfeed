const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { deleteFile } = require('./media');
const { displayName } = require('./people');

// Copy the user's current name and picture onto everything they've written
async function syncAuthor(u) {
  const set = { authorName: displayName(u), authorAvatar: u.avatarId, authorRole: u.role };
  await Promise.all([Post, Comment].map((M) => M.updateMany({ author: u._id }, { $set: set }, { timestamps: false })));
}

async function removePost(post, io) {
  await Promise.all(post.media.map((m) => deleteFile(m.fileId)));
  await Comment.deleteMany({ post: post._id });
  await post.deleteOne();
  io.emit('post:delete', { id: String(post._id) });
}

async function purgeUser(u, io) {
  for (const p of await Post.find({ author: u._id })) await removePost(p, io);
  const ids = await Comment.find({ author: u._id }).distinct('_id');
  const gone = { $or: [{ author: u._id }, { parent: { $in: ids } }] };
  const touched = await Comment.find(gone).distinct('post');
  await Comment.deleteMany(gone);
  for (const post of touched) {
    await Post.updateOne({ _id: post }, { commentCount: await Comment.countDocuments({ post }) }, { timestamps: false });
  }
  const mine = { user: u._id };
  await Post.updateMany({}, { $pull: { reactions: mine, reports: mine, stillThereVotes: mine, clearedVotes: mine } }, { timestamps: false });
  await Comment.updateMany({}, { $pull: { reactions: mine } }, { timestamps: false });
  if (u.avatarId) await deleteFile(u.avatarId);
  await u.deleteOne();
}
module.exports = { syncAuthor, removePost, purgeUser };
