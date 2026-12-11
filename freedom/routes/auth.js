const express = require('express');
const bcrypt = require('bcryptjs');
const passport = require('passport');
const User = require('../models/User');
const router = express.Router();

router.get('/signup', (req, res) => {
  res.render('signup', { error: null });
});

router.post('/signup', async (req, res) => {
  const { name, email, password } = req.body;

  try {
    if (!name || !email || !password) {
      return res.render('signup', { error: 'Please fill in all fields' });
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.render('signup', { error: 'Email already registered' });
    }

    const hash = await bcrypt.hash(password, 10);
    const user = new User({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: hash
    });

    await user.save();

    req.login(user, (err) => {
      if (err) {
        console.error('Auto-login failed:', err);
        return res.render('signup', { error: 'Account created but login failed. Please log in manually.' });
      }
      return res.redirect('/?registered=1');
    });
  } catch (err) {
    console.error('Signup failed:', err);
    res.render('signup', { error: 'Error: ' + (err.message || err) });
  }
});

router.get('/login', (req, res) => {
  res.render('login', { error: req.query.error ? 'Invalid email or password' : null });
});

router.post('/login', (req, res, next) => {
  passport.authenticate('local', (err, user, info) => {
    if (err) return next(err);
    if (!user) return res.redirect('/auth/login?error=1');
    if (user.banned) return res.render('login', { error: 'This account has been banned.' });
    req.logIn(user, (err) => {
      if (err) return next(err);
      return res.redirect('/');
    });
  })(req, res, next);
});

router.get('/logout', (req, res) => {
  req.logout((err) => {
    if (err) console.error(err);
    res.redirect('/');
  });
});

router.get('/me', (req, res) => {
  if (req.isAuthenticated()) {
    res.json({
      loggedIn: true,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role
    });
  } else {
    res.json({ loggedIn: false });
  }
});

module.exports = router;