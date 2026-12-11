const express = require('express');
const ContentBlock = require('../models/ContentBlock');
const { ensureModerator } = require('../middleware/auth');
const router = express.Router();

const SECTIONS = {
  'what-to-expect': { name: 'What to Expect', description: 'The four cards in the “What to expect” section' },
  'kids-youth': { name: 'Kids & Youth', description: 'Cards in the Kids & Youth section' },
  'ministries': { name: 'Ministries', description: 'Cards in “Ways to be part of the family”' }
};

router.get('/manage', ensureModerator, (req, res) => {
  res.render('content-manage', { sections: SECTIONS, user: req.user });
});

router.get('/manage/:section', ensureModerator, async (req, res) => {
  const meta = SECTIONS[req.params.section];
  if (!meta) return res.status(404).send('Section not found');
  const blocks = await ContentBlock.find({ section: req.params.section }).sort({ order: 1 });
  res.render('section-manage', { section: req.params.section, meta, blocks, user: req.user });
});

router.post('/:section', ensureModerator, async (req, res) => {
  if (!SECTIONS[req.params.section]) return res.status(400).send('Invalid section');
  const block = new ContentBlock({
    section: req.params.section,
    title: req.body.title,
    subtitle: req.body.subtitle,
    description: req.body.description,
    order: Number(req.body.order) || 0,
    updatedBy: req.user._id
  });
  await block.save();
  res.redirect('/content/manage/' + req.params.section);
});

router.post('/:section/delete/:id', ensureModerator, async (req, res) => {
  await ContentBlock.findByIdAndDelete(req.params.id);
  res.redirect('/content/manage/' + req.params.section);
});

router.get('/seed', ensureModerator, async (req, res) => {
  const existing = await ContentBlock.countDocuments({ section: { $in: ['what-to-expect', 'kids-youth', 'ministries'] } });
  if (existing > 0) return res.send('Already seeded. Delete existing blocks first if you want to re-seed.');

  const blocks = [
    // What to Expect
    { section: 'what-to-expect', title: 'Where do I go?', description: 'Come in through the main entrance under the canopy. Someone from the Freedom family will meet you at the Welcome Center.', order: 1 },
    { section: 'what-to-expect', title: 'How long is worship?', description: 'A little more than an hour. We sing first. The words are on the screen. Pastor Tim Thomas usually preaches after the time of giving.', order: 2 },
    { section: 'what-to-expect', title: 'What should I wear?', description: 'Come comfortable. People here wear everything from suits to shorts.', order: 3 },
    { section: 'what-to-expect', title: 'What about my kids?', description: 'Families worship in song together. Children are then dismissed for age-appropriate teaching. You are welcome to go with them.', order: 4 },

    // Kids & Youth
    { section: 'kids-youth', title: 'Nursery', subtitle: '8 weeks to 2 years', description: 'Provided at 9:45 AM small groups and at 11:00 AM worship.', order: 1 },
    { section: 'kids-youth', title: 'Freedom Kids', subtitle: 'Preschool through 5th grade', description: 'Sundays at 11:00 AM, with Kayla Bloodworth.', order: 2 },
    { section: 'kids-youth', title: 'Students', subtitle: '6th through 12th grade', description: 'Freedom Refuge Youth meets Wednesdays at 6:30 PM with Pastor Patrick Rainey.', order: 3 },

    // Ministries
    { section: 'ministries', title: 'Cafe Central', description: 'A free hot meal every Tuesday, 11:00 AM to 1:00 PM. Ann Bowen has directed it since 2009.', order: 1 },
    { section: 'ministries', title: 'Celebrate Recovery', description: 'Thursdays at 6:30 PM for anyone with a hurt, habit, or hang-up. Mark Williams directs it.', order: 2 },
    { section: 'ministries', title: 'Small groups', description: 'Sunday groups run 9:45 to 10:45 AM. Wednesday groups meet at 6:30 PM after the family meal.', order: 3 },
    { section: 'ministries', title: 'Gifted Hands', description: 'Sundays at 10:30 AM for children with disabilities. Pre-registration is required.', order: 4 },
    { section: 'ministries', title: 'The Living Room', description: 'College ministry for ages 18–25, every other Monday at 6:30 PM in the Rainey home.', order: 5 },
    { section: 'ministries', title: 'Give', description: 'Give to the church, or toward the new gathering foyer, through Church Center.', order: 6 }
  ];

  await ContentBlock.insertMany(blocks);
  res.send('Seeded What to Expect, Kids & Youth, and Ministries. You can now edit them in the dashboard.');
});

router.get('/what-to-expect', async (req, res) => {
  const blocks = await ContentBlock.find({ section: 'what-to-expect', active: true }).sort({ order: 1 });
  res.json(blocks);
});

router.get('/kids', async (req, res) => {
  const blocks = await ContentBlock.find({ section: 'kids-youth', active: true }).sort({ order: 1 });
  res.json(blocks);
});

router.get('/ministries', async (req, res) => {
  const blocks = await ContentBlock.find({ section: 'ministries', active: true }).sort({ order: 1 });
  res.json(blocks);
});

module.exports = router;