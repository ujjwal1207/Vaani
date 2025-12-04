const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const {
  addFriend,
  removeFriend,
  getFriends,
  getFriendRequests,
  acceptFriendRequest,
  rejectFriendRequest
} = require('../controllers/friends');

// @route   GET /api/friends/test
// @desc    Test route to check if friends routes are working
// @access  Public
router.get('/test', (req, res) => {
  res.json({ message: 'Friends routes are working!' });
});

// @route   POST /api/friends/add
// @desc    Add a friend
// @access  Private
router.post('/add', auth, addFriend);

// @route   DELETE /api/friends/remove/:friendId
// @desc    Remove a friend
// @access  Private
router.delete('/remove/:friendId', auth, removeFriend);

// @route   GET /api/friends
// @desc    Get user's friends list
// @access  Private
router.get('/', auth, getFriends);

// @route   GET /api/friends/requests
// @desc    Get pending friend requests
// @access  Private
router.get('/requests', auth, getFriendRequests);

// @route   POST /api/friends/accept/:requestId
// @desc    Accept friend request
// @access  Private
router.post('/accept/:requestId', auth, acceptFriendRequest);

// @route   POST /api/friends/reject/:requestId
// @desc    Reject friend request
// @access  Private
router.post('/reject/:requestId', auth, rejectFriendRequest);

module.exports = router;
