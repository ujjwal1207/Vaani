const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { withResolvedPresence } = require('../utils/presence');
const { verifyGoogleIdToken, isGoogleAuthConfigured } = require('../utils/googleAuth');

const TOKEN_TTL = '24h';

const signToken = user =>
  jwt.sign(
    { userId: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: TOKEN_TTL }
  );

/** The shape the client expects back from any auth entry point. */
const publicUser = user => ({
  id: user._id,
  _id: user._id,
  username: user.username,
  email: user.email,
  mobileNumber: user.mobileNumber,
  avatarUrl: user.avatarUrl,
  authProvider: user.authProvider,
  preferredLanguage: user.preferredLanguage,
  // Presence is owned by the socket layer. Reporting 'online' here just
  // because someone hit an HTTP endpoint is what made offline users show up
  // as online.
  status: user.status || 'offline'
});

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
      password: hashedPassword,
      authProvider: 'local'
    });

    await user.save();

    // Hand back a token so the client doesn't have to immediately re-POST the
    // credentials to /login. The old two-step flow doubled the failure surface
    // of signup for no benefit.
    res.status(201).json({
      message: 'User registered successfully',
      token: signToken(user),
      user: publicUser(user)
    });
  } catch (err) {
    console.error('Registration error:', err);

    // Handle Mongo duplicate key errors (e.g. lingering unique indexes)
    if (err && err.code === 11000) {
      const field = Object.keys(err.keyPattern || err.keyValue || {})[0];

      if (field === 'mobileNumber') {
        return res.status(400).json({ error: 'Mobile number already registered' });
      }

      if (field === 'username') {
        return res.status(400).json({ error: 'Username already taken' });
      }

      if (field === 'email') {
        return res.status(400).json({ error: 'Email already in use' });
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
    if (!mobileNumber || !password) {
      return res.status(400).json({ error: 'Mobile number and password are required' });
    }

    const user = await User.findOne({ mobileNumber });
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });

    // A Google-only account has no password hash; bcrypt.compare would throw
    // on an undefined hash instead of returning a clean 400.
    if (!user.password) {
      return res.status(400).json({
        error: 'This account uses Google Sign-In. Continue with Google instead.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ error: 'Invalid credentials' });

    // Deliberately NOT setting status: 'online' here. Logging in is not being
    // connected — the socket handshake is. Marking online on an HTTP call left
    // users stuck online whenever the socket never connected or the tab closed
    // during the handshake.
    user.lastActive = Date.now();
    await user.save();

    res.json({
      token: signToken(user),
      user: publicUser(user)
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
};

// ---------------------------------------------------------------------------
// Google OAuth (Google Identity Services credential / ID token)
// ---------------------------------------------------------------------------

/**
 * Derive a unique username from the Google profile. Google gives us a display
 * name and an email, neither of which is guaranteed unique in our collection.
 */
const generateUniqueUsername = async (name, email) => {
  const base = (name || email?.split('@')[0] || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 20) || 'user';

  if (!(await User.exists({ username: base }))) return base;

  for (let i = 1; i <= 50; i++) {
    const candidate = `${base}${i}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }

  // Fall back to something collision-proof rather than failing the signup.
  return `${base}${Date.now().toString(36).slice(-6)}`;
};

const googleAuth = async (req, res) => {
  try {
    if (!isGoogleAuthConfigured()) {
      return res.status(503).json({
        error: 'Google Sign-In is not configured on this server. Set GOOGLE_CLIENT_ID.'
      });
    }

    const { credential, idToken } = req.body;
    const token = credential || idToken;

    if (!token) {
      return res.status(400).json({ error: 'Google credential is required' });
    }

    let profile;
    try {
      profile = await verifyGoogleIdToken(token);
    } catch (err) {
      console.warn('Google token verification failed:', err.message);
      return res.status(401).json({ error: 'Invalid or expired Google credential' });
    }

    const { googleId, email, emailVerified, name, picture } = profile;

    if (!email || !emailVerified) {
      return res.status(401).json({
        error: 'Your Google account has no verified email address'
      });
    }

    // 1. Returning Google user.
    let user = await User.findOne({ googleId });

    // 2. Existing account with the same verified email — link it rather than
    //    creating a duplicate the user can never log into.
    if (!user) {
      user = await User.findOne({ email });
      if (user) {
        user.googleId = googleId;
        if (!user.avatarUrl && picture) user.avatarUrl = picture;
      }
    }

    // 3. Brand new user.
    if (!user) {
      user = new User({
        username: await generateUniqueUsername(name, email),
        email,
        googleId,
        avatarUrl: picture,
        authProvider: 'google'
      });
    }

    user.lastActive = Date.now();
    await user.save();

    res.json({
      token: signToken(user),
      user: publicUser(user),
      // Google accounts have no mobile number; the client can prompt for one
      // if it ever needs it.
      isNewUser: !user.mobileNumber
    });
  } catch (err) {
    console.error('Google auth error:', err);

    if (err.code === 11000) {
      return res.status(409).json({
        error: 'An account with these details already exists. Try signing in with your password.'
      });
    }

    res.status(500).json({ error: 'Google Sign-In failed' });
  }
};

// Get current user
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Touch recency only. `status` stays whatever the socket layer set — see
    // the note in `login`.
    await User.updateOne({ _id: user._id }, { $set: { lastActive: Date.now() } });

    res.json(withResolvedPresence(user));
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

    // Single source of truth for "is this person actually reachable right
    // now" — shared with /api/friends so the two endpoints can't disagree.
    const now = Date.now();
    const updatedFriends = currentUser.friends.map(user => withResolvedPresence(user, now));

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

    // Escape regex metacharacters — a query like "a+" or "(" would otherwise
    // throw, and ".*" would match every user in the collection.
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchRegex = new RegExp(escaped, 'i');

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

    const now = Date.now();
    res.json(users.map(user => withResolvedPresence(user, now)));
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

// NOTE: `getSupportedLanguages` used to live here and was wired to
// GET /api/auth/languages. It destructured a `getSupportedLanguages` export
// that utils/translator.js never had (it exports only translateText and
// translateBatch), so it threw TypeError and returned 500 on every call — a
// leftover from the Azure translator module. No client called it. The
// language list is a client-side constant now
// (client/src/constants/supportedLanguages.js).

module.exports = {
  register,
  login,
  googleAuth,
  getMe,
  getUsers,
  updateLanguage,
  searchUsers
};
