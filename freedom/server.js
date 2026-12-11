require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const passport = require('passport');
const path = require('path');

const app = express();

async function startServer() {
  try {
    console.log('Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB connected successfully');

    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(express.static(path.join(__dirname, 'public')));
    app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'views'));

    app.use(session({
      secret: process.env.SESSION_SECRET || 'freedom-church-secret',
      resave: false,
      saveUninitialized: false,
      store: MongoStore.create({ mongoUrl: process.env.MONGO_URI }),
      cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 }
    }));

    require('./config/passport')(passport);
    app.use(passport.initialize());
    app.use(passport.session());

    app.use((req, res, next) => {
      res.locals.user = req.user || null;
      next();
    });

    app.use('/auth', require('./routes/auth'));
    app.use('/admin', require('./routes/admin'));
    app.use('/events', require('./routes/events'));
    app.use('/content', require('./routes/content'));
    app.use('/news', require('./routes/news'));

    app.get('/dashboard', (req, res) => {
      if (!req.isAuthenticated()) return res.redirect('/auth/login');
      res.render('dashboard', { user: req.user });
    });

    app.get('/', (req, res) => {
      res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });

    app.use((req, res) => {
      res.status(404).send('Page not found');
    });

    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => console.log(`Freedom Church server running on port ${PORT}`));
  } catch (err) {
    console.error('Failed to connect to MongoDB:', err);
    process.exit(1);
  }
}

startServer();