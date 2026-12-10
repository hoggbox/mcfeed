const { mediaUrl } = require('./shape');
const OWNER = (process.env.OWNER_EMAIL || 'imhoggbox@gmail.com').trim().toLowerCase();
const isOwner = (u) => u.email === OWNER;
const displayName = (u) => (u.postAs !== 'username' && u[u.postAs]) || u.username;
const publicUser = (u) => ({
  id: String(u._id), username: u.username, email: u.email, role: u.role, isOwner: isOwner(u),
  realName: u.realName, nickname: u.nickname, postAs: u.postAs,
  avatar: u.avatarId ? mediaUrl(u.avatarId) : null
});
module.exports = { OWNER, isOwner, displayName, publicUser };
