const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true
  },
  mobileNumber: {
    type: String,
    required: true,
    unique: true
  },
  password: {
    type: String,
    required: true
  },
  email: String,
  preferredLanguage: {
    type: String,
    default: 'en'
  },
  socketId: String,
  status: {
    type: String,
    enum: ['online', 'offline'],
    default: 'offline'
  },
  lastActive: {
    type: Date,
    default: Date.now
  },
  friends: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }]
}, { timestamps: true });

// ---- Indexes ----
// username and mobileNumber are auto-indexed by `unique: true`.
// Add covering indexes for presence + recency scans.
userSchema.index({ status: 1, lastActive: -1 });
userSchema.index({ socketId: 1 });
userSchema.index({ friends: 1 }); // for "who am I friends with" queries

module.exports = mongoose.model('User', userSchema);
