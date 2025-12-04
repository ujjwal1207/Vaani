const User = require('../models/User');

// Add friend
const addFriend = async (req, res) => {
  console.log('🔄 AddFriend endpoint hit');
  console.log('Request body:', req.body);
  console.log('User:', req.user);
  
  try {
    const { friendId } = req.body;
    const userId = req.user.userId;

    console.log('Extracted userId:', userId);
    console.log('Extracted friendId:', friendId);

    // Check if trying to add self
    if (userId === friendId) {
      console.log('Cannot add self');
      return res.status(400).json({ message: 'Cannot add yourself as a friend' });
    }

    // Check if friend exists
    console.log('Checking if friend exists...');
    const friend = await User.findById(friendId);
    if (!friend) {
      console.log('Friend not found');
      return res.status(404).json({ message: 'User not found' });
    }
    console.log('Friend found:', friend.username);

    // Check if already friends
    console.log('Checking current user...');
    const user = await User.findById(userId);
    if (!user) {
      console.log('Current user not found');
      return res.status(404).json({ message: 'Current user not found' });
    }
    console.log('Current user found:', user.username);
    
    if (user.friends && user.friends.includes(friendId)) {
      console.log('Already friends');
      return res.status(409).json({ message: 'User is already in your contacts' });
    }

    // Add friend to both users' friend lists
    console.log('Adding friend to user lists...');
    await User.findByIdAndUpdate(
      userId, 
      { 
        $addToSet: { friends: friendId }
      },
      { 
        upsert: false,
        runValidators: true 
      }
    );

    await User.findByIdAndUpdate(
      friendId, 
      { 
        $addToSet: { friends: userId }
      },
      { 
        upsert: false,
        runValidators: true 
      }
    );

    console.log('Friend added successfully');
    res.json({ message: 'Friend added successfully' });
  } catch (error) {
    console.error('Add friend error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Remove friend
const removeFriend = async (req, res) => {
  try {
    const { friendId } = req.params;
    const userId = req.user.userId;

    // Remove friend from both users' friend lists
    await User.findByIdAndUpdate(userId, {
      $pull: { friends: friendId }
    });

    await User.findByIdAndUpdate(friendId, {
      $pull: { friends: userId }
    });

    res.json({ message: 'Friend removed successfully' });
  } catch (error) {
    console.error('Remove friend error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get friends list
const getFriends = async (req, res) => {
  try {
    const userId = req.user.userId;
    
    const user = await User.findById(userId).populate('friends', 'username email lastActive socketId status preferredLanguage');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user.friends);
  } catch (error) {
    console.error('Get friends error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Placeholder functions for future friend request system
const getFriendRequests = async (req, res) => {
  try {
    // For now, return empty array
    res.json([]);
  } catch (error) {
    console.error('Get friend requests error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const acceptFriendRequest = async (req, res) => {
  try {
    // Placeholder for friend request acceptance
    res.json({ message: 'Friend request accepted' });
  } catch (error) {
    console.error('Accept friend request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const rejectFriendRequest = async (req, res) => {
  try {
    // Placeholder for friend request rejection
    res.json({ message: 'Friend request rejected' });
  } catch (error) {
    console.error('Reject friend request error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  addFriend,
  removeFriend,
  getFriends,
  getFriendRequests,
  acceptFriendRequest,
  rejectFriendRequest
};
