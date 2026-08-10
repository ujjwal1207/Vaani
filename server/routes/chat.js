const express = require('express');
const router = express.Router();
const { getChatHistory, getUserRooms, translateMessage } = require('../controllers/chat');
const { translateText } = require('../utils/translator');
const auth = require('../middleware/auth');

// Apply auth middleware to all chat routes
router.use(auth);

// Get chat history
router.get('/history', getChatHistory);

// NOTE: POST /message was removed. Messages are sent over Socket.IO
// ('sendMessage' -> socket/messageHandler.js), which is the only path the
// client uses; the REST twin had no callers and duplicated the persist logic.

// Get user's rooms/groups
router.get('/rooms', getUserRooms);

// Translate text (for both messages and UI)
router.post('/translate', async (req, res) => {
  try {
    const { text, targetLang, sourceLang } = req.body;
    
    if (!text || !targetLang) {
      return res.status(400).json({ error: 'Text and target language are required' });
    }

    const translation = await translateText(text, sourceLang || 'auto', targetLang);
    res.json({ translation });
  } catch (error) {
    console.error('Translation error:', error);
    res.status(500).json({ error: 'Translation failed' });
  }
});

// Translate a specific message
router.post('/translate-message', translateMessage);

// Delete conversation
router.delete('/conversation', async (req, res) => {
  try {
    const { type, id } = req.body;
    const userId = req.user.userId;
    
    if (!type || !id) {
      return res.status(400).json({ error: 'Type and ID are required' });
    }
    
    let deleteQuery = {};
    
    if (type === 'user') {
      // Delete direct messages between current user and another user
      deleteQuery = {
        $or: [
          { sender: userId, receiver: id },
          { sender: id, receiver: userId }
        ],
        room: { $exists: false }
      };
    } else if (type === 'room') {
      // Delete all messages in a room
      deleteQuery = { room: id };
    } else {
      return res.status(400).json({ error: 'Invalid type. Use "user" or "room"' });
    }
    
    const Chat = require('../models/Chat');
    const result = await Chat.deleteMany(deleteQuery);
    
    res.json({ 
      message: 'Conversation deleted successfully',
      deletedCount: result.deletedCount 
    });
  } catch (error) {
    console.error('Delete conversation error:', error);
    res.status(500).json({ error: 'Failed to delete conversation' });
  }
});

// Translate multiple messages at once
router.post('/translate-messages', async (req, res) => {
  try {
    const { messageIds, targetLanguage } = req.body;
    
    if (!messageIds || !Array.isArray(messageIds) || !targetLanguage) {
      return res.status(400).json({ error: 'Message IDs array and target language are required' });
    }

    const translations = [];
    const { translateText } = require('../utils/translator');
    const Chat = require('../models/Chat');

    for (const messageId of messageIds) {
      try {
        const message = await Chat.findById(messageId);
        if (!message) continue;

        // Check if translation already exists
        if (message.translations && message.translations.has(targetLanguage)) {
          translations.push({ 
            messageId, 
            translation: message.translations.get(targetLanguage),
            cached: true
          });
          continue;
        }

        // Handle legacy messages without originalContent field
        const textToTranslate = message.originalContent || message.content;
        if (!textToTranslate) continue;

        // Translate the message (auto-detect source language)
        const translatedText = await translateText(textToTranslate, 'auto', targetLanguage);

        // Update message with new translation
        if (!message.translations) {
          message.translations = new Map();
        }
        
        message.translations.set(targetLanguage, translatedText);
        
        // Handle legacy messages by setting originalContent if it doesn't exist
        if (!message.originalContent && message.content) {
          message.originalContent = message.content;
          message.originalLanguage = message.originalLanguage || 'en';
        }

        await message.save();
        
        translations.push({ 
          messageId, 
          translation: translatedText,
          cached: false
        });
      } catch (err) {
        console.error(`Error translating message ${messageId}:`, err);
        translations.push({ 
          messageId, 
          error: 'Translation failed',
          cached: false
        });
      }
    }

    res.json({ translations });
  } catch (error) {
    console.error('Bulk translation error:', error);
    res.status(500).json({ error: 'Bulk translation failed' });
  }
});

module.exports = router;