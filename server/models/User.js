const mongoose = require('mongoose');

// Mongo stores an explicit `null` as a value, and a sparse unique index treats
// two nulls as duplicates just like two identical strings. Blank optionals must
// therefore be *absent*, not null — otherwise the second passwordless Google
// signup dies with `E11000 duplicate key ... mobileNumber: null`.
const blankToUndefined = value =>
  value === null || value === '' ? undefined : value;

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  // Google accounts have no mobile number, so this can't be globally required.
  // The unique index is sparse — several Google users with no number must be
  // able to coexist (a plain unique index treats them all as duplicate nulls).
  mobileNumber: {
    type: String,
    default: undefined,
    set: blankToUndefined,
    required: function () {
      return this.authProvider === 'local';
    }
  },
  password: {
    type: String,
    required: function () {
      return this.authProvider === 'local';
    }
  },
  email: {
    type: String,
    default: undefined,
    set: blankToUndefined,
    lowercase: true,
    trim: true
  },
  // OAuth
  authProvider: {
    type: String,
    enum: ['local', 'google'],
    default: 'local'
  },
  googleId: {
    type: String,
    default: undefined,
    set: blankToUndefined
  },
  avatarUrl: String,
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
// `unique: true` is declared here rather than inline so `sparse` comes with it.
// Without sparse, the second passwordless Google signup fails with E11000 on
// mobileNumber: null.
userSchema.index({ mobileNumber: 1 }, { unique: true, sparse: true });
userSchema.index({ email: 1 }, { unique: true, sparse: true });
userSchema.index({ googleId: 1 }, { unique: true, sparse: true });

// Presence + recency scans.
userSchema.index({ status: 1, lastActive: -1 });
userSchema.index({ socketId: 1 });
userSchema.index({ friends: 1 }); // for "who am I friends with" queries

module.exports = mongoose.model('User', userSchema);
