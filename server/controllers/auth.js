const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const register = async (req, res) => {
  const { username, mobileNumber, password } = req.body;

  try {
    if (!username || !mobileNumber || !password) {
      return res.status(400).json({ error: 'Username, mobile number, and password are required' });
    }

    // Check if mobile number already exists
    const existingMobile = await User.findOne({ mobileNumber });
    if (existingMobile) {
      return res.status(400).json({ error: 'Mobile number already registered' });
    }

    // Check if username already exists
    const existingUsername = await User.findOne({ username });
    if (existingUsername) {
      return res.status(400).json({ error: 'Username already taken' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // Create new user without optional email field
    const user = new User({ 
      username, 
      mobileNumber, 
      password: hashedPassword
    });
    
    await user.save();
    res.status(201).json({ message: 'User registered successfully' });
  } catch (err) {
    console.error('Registration error:', err);

    // Handle Mongo duplicate key errors (e.g., lingering unique indexes)
    if (err && err.code === 11000) {
      const field = Object.keys(err.keyPattern || err.keyValue || {})[0];

      if (field === 'mobileNumber') {
        return res.status(400).json({ error: 'Mobile number already registered' });
      }

      if (field === 'username') {
        return res.status(400).json({ error: 'Username already taken' });
      }

      if (field === 'email') {
        return res.status(400).json({ error: 'Email already in use due to existing index. Contact support to clean legacy data/index.' });
      }

      return res.status(400).json({ error: `Duplicate value for ${field || 'a unique field'}` });
    }

    if (err && err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message });
    }

    res.status(500).json({ error: 'Registration failed' });
  }
};

const login = async (req, res) => {
  const { mobileNumber, password } = req.body;
  
  try {
    const user = await User.findOne({ mobileNumber });
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ error: 'Invalid credentials' });

    // Update user status to online immediately on login
    user.status = 'online';
    user.lastActive = Date.now();
    await user.save();

    const token = jwt.sign(
      { userId: user._id, role: user.role }, 
      process.env.JWT_SECRET, 
      { expiresIn: '24h' }
    );
    
    res.json({ 
      token,
      user: {
        id: user._id,
        username: user.username,
        status: user.status,
        preferredLanguage: user.preferredLanguage
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
};

// Get current user
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Update online status
    user.status = 'online';
    user.lastActive = Date.now();
    await user.save();
    
    res.json(user);
  } catch (err) {
    console.error('Error fetching user:', err);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get user's friends/contacts
const getUsers = async (req, res) => {
  try {
    const currentUser = await User.findById(req.user.userId).populate('friends', '-password');
    
    if (!currentUser) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Update statuses based on last active timestamp
    const now = Date.now();
    const updatedFriends = currentUser.friends.map(user => {
      const isRecent = now - new Date(user.lastActive).getTime() < 300000; // 5 minutes
      return {
        ...user.toObject(),
        status: user.status === 'online' && isRecent ? 'online' : 'offline'
      };
    });
    
    res.json(updatedFriends);
  } catch (err) {
    console.error('Error fetching user friends:', err);
    res.status(500).json({ error: 'Server error' });
  }
};

// Search users by username or email
const searchUsers = async (req, res) => {
  try {
    const { q } = req.query;
    const currentUserId = req.user.userId;
    
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters' });
    }
    
    // Get current user's friends list
    const currentUser = await User.findById(currentUserId).select('friends');
    const friendIds = currentUser.friends.map(id => id.toString());
    
    // Search for users by username or email (case-insensitive)
    const searchRegex = new RegExp(q.trim(), 'i');
    const users = await User.find({
      $and: [
        { _id: { $ne: currentUserId } }, // Exclude current user
        { _id: { $nin: friendIds } }, // Exclude already added friends
        {
          $or: [
            { username: searchRegex },
            { email: searchRegex }
          ]
        }
      ]
    })
    .select('-password')
    .limit(20); // Limit results
    
    res.json(users);
  } catch (err) {
    console.error('Error searching users:', err);
    res.status(500).json({ error: 'Server error' });
  }
};

// Update user's language preference
const updateLanguage = async (req, res) => {
    try {
        const { language } = req.body;
        
        if (!language) {
            return res.status(400).json({ error: 'Language is required' });
        }
        
        // Update user's language preference
        const user = await User.findByIdAndUpdate(
            req.user.userId,
            { preferredLanguage: language },
            { new: true }
        );
        
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }
        
        res.json({ message: 'Language preference updated', language: user.preferredLanguage });
    } catch (err) {
        console.error('Error updating language preference:', err);
        res.status(500).json({ error: 'Server error' });
    }
};

// Get supported languages
const getSupportedLanguages = async (req, res) => {
  try {
    const { getSupportedLanguages } = require('../utils/translator');
    const languages = await getSupportedLanguages();
    res.json(languages);
  } catch (err) {
    console.error('Error getting supported languages:', err);
    res.status(500).json({ error: 'Server error' });
  }
};

module.exports = { register, login, getMe, getUsers, updateLanguage, getSupportedLanguages, searchUsers };