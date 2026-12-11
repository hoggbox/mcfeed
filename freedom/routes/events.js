const express = require('express');
const Event = require('../models/Event');
const { ensurePoster } = require('../middleware/auth');
const router = express.Router();

router.get('/', async (req, res) => {
  const events = await Event.find().sort({ date: 1 });
  res.json(events);
});

router.get('/manage', ensurePoster, async (req, res) => {
  const events = await Event.find().sort({ date: 1 });
  res.render('events-manage', { events, user: req.user });
});

router.post('/', ensurePoster, async (req, res) => {
  const event = new Event({
    title: req.body.title,
    description: req.body.description,
    date: req.body.date,
    time: req.body.time,
    location: req.body.location,
    createdBy: req.user._id
  });
  await event.save();
  res.redirect('/events/manage');
});

router.post('/delete/:id', ensurePoster, async (req, res) => {
  await Event.findByIdAndDelete(req.params.id);
  res.redirect('/events/manage');
});

module.exports = router;