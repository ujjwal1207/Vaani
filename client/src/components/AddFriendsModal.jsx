import React, { useState, useEffect } from 'react';
import api from '../services/Api';

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:2000";

const AddFriendsModal = ({ isOpen, onClose, onUserAdded, currentUserId }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [addingUserId, setAddingUserId] = useState(null);

  // Search for users
  const searchUsers = async (query) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setLoading(true);
    setError('');
    
    try {
      const response = await api.get('/api/auth/search-users', {
        params: { q: query }
      });
      
      // Filter out current user from results
      const filteredResults = response.data.filter(user => user._id !== currentUserId);
      setSearchResults(filteredResults);
    } catch (err) {
      console.error('Error searching users:', err);
      setError('Failed to search users. Please try again.');
      setSearchResults([]);
    } finally {
      setLoading(false);
    }
  };

  // Add user as friend/contact
  const addUser = async (userId) => {
    setAddingUserId(userId);
    setError('');
    
    try {
      await api.post('/api/friends/add', {
        friendId: userId
      });
      
      // Find the added user in search results
      const addedUser = searchResults.find(user => user._id === userId);
      if (addedUser) {
        // Call the callback to add user to contacts list
        onUserAdded({
          id: addedUser._id,
          name: addedUser.username || 'Unknown',
          socketId: addedUser.socketId,
          status: addedUser.status === "online" && addedUser.socketId ? "online" : "offline",
          lastSeen: addedUser.lastActive ? new Date(addedUser.lastActive) : new Date(),
          avatar: (addedUser.username && addedUser.username.charAt(0).toUpperCase()) || 'U',
          preferredLanguage: addedUser.preferredLanguage,
        });
        
        // Remove from search results
        setSearchResults(prev => prev.filter(user => user._id !== userId));
      }
      
    } catch (err) {
      console.error('Error adding user:', err);
      if (err.response?.status === 409) {
        setError('This user is already in your contacts.');
      } else {
        setError('Failed to add user. Please try again.');
      }
    } finally {
      setAddingUserId(null);
    }
  };

  // Handle search input change
  useEffect(() => {
    const debounceTimer = setTimeout(() => {
      searchUsers(searchTerm);
    }, 300);

    return () => clearTimeout(debounceTimer);
  }, [searchTerm]);

  // Reset state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setSearchTerm('');
      setSearchResults([]);
      setError('');
      setAddingUserId(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center backdrop-blur-sm">
      <div 
        className="w-full max-w-md mx-4 rounded-2xl shadow-2xl"
        style={{
          background: "var(--modal-bg)",
          border: "1px solid var(--border-divider)",
        }}
      >
        {/* Header */}
        <div 
          className="px-6 py-4 border-b"
          style={{ borderColor: "var(--border-divider)" }}
        >
          <div className="flex items-center justify-between">
            <h3 
              className="text-lg font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              Add New Contact
            </h3>
            <button
              onClick={onClose}
              className="p-2 rounded-lg transition-colors hover:bg-opacity-80"
              style={{ 
                color: "var(--text-muted)",
                background: "var(--button-surface)"
              }}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="p-6">
          <div className="relative">
            <input
              type="text"
              placeholder="Search by username or email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-3 rounded-xl focus:outline-none transition-all"
              style={{
                background: "var(--input-bg)",
                border: "1px solid var(--input-border)",
                color: "var(--text-primary)",
              }}
              onFocus={(e) => {
                e.target.style.borderColor = "var(--input-border-focus)";
                e.target.style.background = "var(--input-focus-bg)";
              }}
              onBlur={(e) => {
                e.target.style.borderColor = "var(--input-border)";
                e.target.style.background = "var(--input-bg)";
              }}
            />
            <svg 
              className="w-5 h-5 absolute left-3 top-3.5"
              style={{ color: "var(--text-muted)" }}
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>

          {/* Error Message */}
          {error && (
            <div 
              className="mt-3 p-3 rounded-lg text-sm"
              style={{ 
                background: "var(--error-bg)", 
                color: "var(--error-text)",
                border: "1px solid var(--error-border)"
              }}
            >
              {error}
            </div>
          )}

          {/* Loading */}
          {loading && (
            <div className="mt-4 text-center py-4">
              <div className="inline-block animate-spin rounded-full h-6 w-6 border-b-2" style={{ borderColor: "var(--text-muted)" }}></div>
              <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>Searching...</p>
            </div>
          )}

          {/* Search Results */}
          <div className="mt-4 max-h-64 overflow-y-auto">
            {searchResults.length > 0 ? (
              <div className="space-y-2">
                {searchResults.map((user) => (
                  <div
                    key={user._id}
                    className="flex items-center justify-between p-3 rounded-xl transition-colors"
                    style={{
                      background: "var(--card-bg)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-center space-x-3">
                      <div 
                        className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold"
                        style={{
                          background: "linear-gradient(135deg, rgba(56, 189, 248, 0.2) 0%, rgba(79, 70, 229, 0.35) 100%)",
                          border: "1px solid var(--border-strong)",
                        }}
                      >
                        {user.username?.charAt(0).toUpperCase() || 'U'}
                      </div>
                      <div>
                        <div 
                          className="font-medium"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {user.username || 'Unknown User'}
                        </div>
                        <div 
                          className="text-sm"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {user.email}
                        </div>
                      </div>
                    </div>
                    
                    <button
                      onClick={() => addUser(user._id)}
                      disabled={addingUserId === user._id}
                      className="px-4 py-2 rounded-lg text-sm font-medium transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{
                        background: "var(--button-primary)",
                        color: "var(--button-text)",
                        border: "1px solid var(--button-border)",
                      }}
                    >
                      {addingUserId === user._id ? 'Adding...' : 'Add'}
                    </button>
                  </div>
                ))}
              </div>
            ) : searchTerm && !loading ? (
              <div className="text-center py-8">
                <svg 
                  className="w-12 h-12 mx-auto mb-3"
                  style={{ color: "var(--text-muted)" }}
                  fill="none" 
                  stroke="currentColor" 
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.172 16.172a4 4 0 015.656 0M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <p 
                  className="text-sm"
                  style={{ color: "var(--text-muted)" }}
                >
                  No users found for "{searchTerm}"
                </p>
              </div>
            ) : !searchTerm ? (
              <div className="text-center py-8">
                <svg 
                  className="w-12 h-12 mx-auto mb-3"
                  style={{ color: "var(--text-muted)" }}
                  fill="none" 
                  stroke="currentColor" 
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                <p 
                  className="text-sm"
                  style={{ color: "var(--text-muted)" }}
                >
                  Start typing to search for users
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AddFriendsModal;