const express = require('express');
const router = express.Router();
const { register, login, googleAuth, getMe, getUsers, updateLanguage, searchUsers } = require('../controllers/auth');
const auth = require('../middleware/auth');

// Public routes
router.post('/register', register);
router.post('/login', login);
router.post('/google', googleAuth);

// Protected routes
router.get('/me', auth, getMe);
router.get('/users', auth, getUsers);
router.get('/search-users', auth, searchUsers);
router.put('/language', auth, updateLanguage);

module.exports = router;
