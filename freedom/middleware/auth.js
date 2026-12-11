function ensureAuth(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.redirect('/auth/login');
}

function ensurePoster(req, res, next) {
  if (req.isAuthenticated() && ['poster', 'moderator', 'admin'].includes(req.user.role)) return next();
  res.status(403).send('Access denied');
}

function ensureModerator(req, res, next) {
  if (req.isAuthenticated() && ['moderator', 'admin'].includes(req.user.role)) return next();
  res.status(403).send('Access denied');
}

function ensureAdmin(req, res, next) {
  if (req.isAuthenticated() && req.user.email === 'imhoggbox@gmail.com') return next();
  res.status(403).send('Admin access only');
}

module.exports = { ensureAuth, ensurePoster, ensureModerator, ensureAdmin };