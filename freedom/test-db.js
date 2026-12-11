require('dotenv').config();
const mongoose = require('mongoose');

console.log('URI loaded:', process.env.MONGO_URI ? 'Yes' : 'NO - .env not loading');
console.log('Trying to connect...');

mongoose.connect(process.env.MONGO_URI, {
  serverSelectionTimeoutMS: 10000,
  connectTimeoutMS: 10000
})
.then(() => {
  console.log('SUCCESS - Connected to MongoDB');
  process.exit(0);
})
.catch(err => {
  console.error('FAILED:', err.message);
  process.exit(1);
});