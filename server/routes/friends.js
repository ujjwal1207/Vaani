const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { addFriend } = require('../controllers/friends');

// @route   POST /api/friends/add
// @desc    Add a friend
// @access  Private
router.post('/add', auth, addFriend);

// Removed — all had zero callers:
//   GET    /test                  a "routes are working!" stub
//   GET    /                      duplicated GET /api/auth/users, which is what
//                                 the client actually calls; two presence read
//                                 paths could disagree
//   GET    /requests              placeholder returning []
//   POST   /accept/:requestId     placeholder returning a canned message
//   POST   /reject/:requestId     placeholder returning a canned message
//   DELETE /remove/:friendId      real logic, but never wired to any UI
// See git history if the friend-request system is picked up again.

module.exports = router;
