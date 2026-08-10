const User = require('../models/User');

// Add friend
//
// The other handlers that used to live here (removeFriend, getFriends, and the
// getFriendRequests / acceptFriendRequest / rejectFriendRequest placeholders)
// had no routes left pointing at them — see the note in routes/friends.js.
const addFriend = async (req, res) => {
  try {
    const { friendId } = req.body;
    const userId = req.user.userId;

    if (!friendId) {
      return res.status(400).json({ message: 'friendId is required' });
    }

    // Check if trying to add self
    if (userId === friendId) {
      return res.status(400).json({ message: 'Cannot add yourself as a friend' });
    }

    // Check if friend exists
    const friend = await User.findById(friendId).select('_id username');
    if (!friend) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Check if already friends
    const user = await User.findById(userId).select('_id friends');
    if (!user) {
      return res.status(404).json({ message: 'Current user not found' });
    }

    if (user.friends && user.friends.some(id => id.toString() === friendId)) {
      return res.status(409).json({ message: 'User is already in your contacts' });
    }

    // Add to both users' friend lists. $addToSet is idempotent, so a race
    // between two simultaneous adds still ends with a single entry each.
    await Promise.all([
      User.updateOne({ _id: userId }, { $addToSet: { friends: friendId } }),
      User.updateOne({ _id: friendId }, { $addToSet: { friends: userId } })
    ]);

    res.json({ message: 'Friend added successfully' });
  } catch (error) {
    console.error('Add friend error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { addFriend };
