// src/contexts/AuthContext.jsx
import React, { createContext, useState, useEffect, useCallback, useContext } from 'react';
import axios from 'axios';
import { API_URL, TOKEN_STORAGE_KEY } from '../config';
import socketManager from '../utils/socketManager';

export const AuthContext = createContext();

/**
 * Apply (or clear) the auth token on the shared axios defaults.
 *
 * The server's middleware reads `x-auth-token`; `Authorization: Bearer` is
 * sent too because the socket handshake and a few routes accept that form.
 */
const applyAuthHeader = token => {
  if (token) {
    axios.defaults.headers.common['x-auth-token'] = token;
    axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common['x-auth-token'];
    delete axios.defaults.headers.common['Authorization'];
  }
};

const readStoredToken = () => {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
};

// Set the header synchronously at module load so a request fired before the
// provider's first effect still carries the token.
applyAuthHeader(readStoredToken());

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(readStoredToken);
  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState('Checking authentication...');

  const isAuthenticated = Boolean(token && user);

  /**
   * Persist a session and hydrate the user in one place.
   *
   * The /me refresh happens BEFORE any state is committed. Committing first
   * flipped isAuthenticated to true, so PublicRoute navigated to /dashboard
   * while a failing /me still made login() return {success:false} — the caller
   * then set an error on a component React had already unmounted, and the user
   * landed on the dashboard having been told login failed.
   */
  const establishSession = useCallback(async (newToken, userFromResponse) => {
    applyAuthHeader(newToken);

    let profile = userFromResponse || null;
    try {
      // Refresh from /me so friends, preferredLanguage and _id are populated.
      const res = await axios.get(`${API_URL}/api/auth/me`);
      profile = res.data;
    } catch (err) {
      // A 401 means the token we were just handed is already invalid — that is
      // a real login failure. Anything else (500, timeout) is a server hiccup;
      // the token is good, so fall back to the user object the auth endpoint
      // returned rather than throwing away a valid session.
      if (err.response?.status === 401 || !profile) {
        applyAuthHeader(readStoredToken());
        throw err;
      }
      console.warn('Could not load full profile after sign-in:', err.message);
    }

    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(profile);
    return profile;
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    applyAuthHeader(null);
    setToken(null);
    setUser(null);
    // Drop the live socket too. Logging out while the socket stayed connected
    // is precisely how a signed-out user kept showing as online to friends.
    socketManager.cleanup();
  }, []);

  // ---- Session restore on boot ----
  useEffect(() => {
    let cancelled = false;

    const checkAuth = async () => {
      const storedToken = readStoredToken();

      if (!storedToken) {
        if (!cancelled) setLoading(false);
        return;
      }

      applyAuthHeader(storedToken);

      try {
        setLoadingMessage('Validating your session...');
        const res = await axios.get(`${API_URL}/api/auth/me`);
        if (cancelled) return;
        setUser(res.data);
        setToken(storedToken);
      } catch (err) {
        if (cancelled) return;
        // Only discard the token when the server actively rejects it. A
        // network blip or a cold-starting backend used to log the user out.
        const status = err.response?.status;
        if (status === 401 || status === 403 || status === 404) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          applyAuthHeader(null);
          setToken(null);
        } else {
          console.warn('Could not reach the server to validate the session:', err.message);
          setToken(storedToken);
        }
        setUser(null);
      } finally {
        if (!cancelled) {
          setLoadingMessage('Starting application...');
          setLoading(false);
        }
      }
    };

    checkAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const toErrorMessage = (err, fallback) =>
    err.response?.data?.error ||
    err.response?.data?.message ||
    (err.code === 'ERR_NETWORK'
      ? `Cannot reach the server at ${API_URL}. Is the backend running?`
      : fallback);

  // Login with mobile number + password
  const login = useCallback(
    async (mobileNumber, password) => {
      try {
        setLoadingMessage('Logging in...');
        const res = await axios.post(`${API_URL}/api/auth/login`, { mobileNumber, password });

        setLoadingMessage('Loading your profile...');
        await establishSession(res.data.token, res.data.user);

        return { success: true };
      } catch (err) {
        return { success: false, error: toErrorMessage(err, 'Login failed') };
      }
    },
    [establishSession]
  );

  // Register, then sign straight in with the token the server returns
  const register = useCallback(
    async userData => {
      try {
        setLoadingMessage('Creating your account...');
        const res = await axios.post(`${API_URL}/api/auth/register`, {
          username: userData.username,
          mobileNumber: userData.mobileNumber,
          password: userData.password
        });

        setLoadingMessage('Logging you in...');

        // The register endpoint now returns a token directly. Fall back to a
        // login round-trip if we're talking to an older backend.
        if (res.data?.token) {
          await establishSession(res.data.token, res.data.user);
          return { success: true };
        }

        return await login(userData.mobileNumber, userData.password);
      } catch (err) {
        return { success: false, error: toErrorMessage(err, 'Registration failed') };
      }
    },
    [establishSession, login]
  );

  /**
   * Exchange a Google Identity Services credential (an ID token) for our JWT.
   * Same entry point for sign-in and sign-up — the server links or creates.
   */
  const loginWithGoogle = useCallback(
    async credential => {
      try {
        setLoadingMessage('Signing in with Google...');
        const res = await axios.post(`${API_URL}/api/auth/google`, { credential });

        setLoadingMessage('Loading your profile...');
        await establishSession(res.data.token, res.data.user);

        return { success: true, isNewUser: res.data.isNewUser };
      } catch (err) {
        return { success: false, error: toErrorMessage(err, 'Google Sign-In failed') };
      }
    },
    [establishSession]
  );

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  // A 401 from anywhere means the token is dead — tear the session down so the
  // router sends the user to /login instead of rendering a broken dashboard.
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,
      error => {
        if (error.response?.status === 401 && readStoredToken()) {
          clearSession();
        }
        return Promise.reject(error);
      }
    );

    return () => axios.interceptors.response.eject(interceptor);
  }, [clearSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        token,
        isAuthenticated,
        loading,
        loadingMessage,
        setLoadingMessage,
        login,
        register,
        loginWithGoogle,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
