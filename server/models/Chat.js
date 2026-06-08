const mongoose = require('mongoose');

const chatSchema = new mongoose.Schema({
  sender: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  receiver: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User'
  },
  originalContent: { 
    type: String, 
    required: true 
  },
  content: { 
    type: String, 
    required: true 
  },
  originalLanguage: {
    type: String,
    default: 'en'
  },
  translations: {
    type: Map,
    of: String,
    default: new Map()
  },
  timestamp: { 
    type: Date, 
    default: Date.now 
  },
  room: { 
    type: String
  },
  isGroupMessage: {
    type: Boolean,
    default: false
  }
});

// ---- Indexes for common query patterns ----
// Direct message history: find({ sender, receiver }).sort({ timestamp: -1 })
// Reversed pairs (B→A) are caught by a separate compound index below.
chatSchema.index({ sender: 1, receiver: 1, timestamp: -1 });
chatSchema.index({ receiver: 1, sender: 1, timestamp: -1 });
// Room/group chat history: find({ room }).sort({ timestamp: -1 })
chatSchema.index({ room: 1, timestamp: -1 });
// Global feed / undelivered-message scans
chatSchema.index({ timestamp: -1 });

module.exports = mongoose.model('Chat', chatSchema);
