import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { message, Modal } from 'antd';
import api from '../services/api';

const AuthContext = createContext();
const ADMIN_INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const ADMIN_LAST_ACTIVITY_KEY = 'adminLastActivity';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const lastActivityRef = useRef(Date.now());

  useEffect(() => {
    checkAuthStatus();
  }, []);

  const checkAuthStatus = async () => {
    try {
      const token = localStorage.getItem('adminToken');
      const cachedAdmin = localStorage.getItem('adminUser');

      if (token) {
        const lastActivity = Number(localStorage.getItem(ADMIN_LAST_ACTIVITY_KEY));
        if (
          Number.isFinite(lastActivity)
          && lastActivity > 0
          && Date.now() - lastActivity >= ADMIN_INACTIVITY_TIMEOUT_MS
        ) {
          logout();
          return;
        }
        if (!Number.isFinite(lastActivity) || lastActivity <= 0) {
          localStorage.setItem(ADMIN_LAST_ACTIVITY_KEY, String(Date.now()));
        }

        api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        const response = await api.get('/auth/admin/me');
        
        if (response.data.success) {
          const adminData = response.data.data.admin;
          setUser(adminData);
          setIsAuthenticated(true);
          localStorage.setItem('adminUser', JSON.stringify(adminData));
        } else {
          logout();
        }
      }
    } catch (error) {
      console.error('Auth check error:', error);
      const status = error.response?.status;

      // Only force logout for invalid/expired auth.
      if (status === 401 || status === 403) {
        logout();
      } else {
        // Keep the user signed in during transient errors (e.g., 429 rate limit).
        const token = localStorage.getItem('adminToken');
        const cachedAdmin = localStorage.getItem('adminUser');

        if (token) {
          setIsAuthenticated(true);
          if (cachedAdmin) {
            try {
              setUser(JSON.parse(cachedAdmin));
            } catch (parseError) {
              console.error('Failed to parse cached admin data:', parseError);
            }
          }
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (credentials) => {
    try {
      console.log('Attempting login with:', credentials.email);
      console.log('API base URL:', api.defaults.baseURL);
      
      const response = await api.post('/auth/login', credentials);
      
      console.log('Login response:', response.data);

      if (response.data?.data?.requiresOtp) {
        return {
          success: false,
          requiresOtp: true,
          setupRequired: !!response.data?.data?.setupRequired,
          verificationId: response.data?.data?.verificationId,
          setupKey: response.data?.data?.setupKey,
          otpAuthUrl: response.data?.data?.otpAuthUrl,
          accountLabel: response.data?.data?.accountLabel,
          issuer: response.data?.data?.issuer,
          message: response.data?.message || 'Authenticator code is required'
        };
      }
      
      if (response.data.success && response.data.data.isAdmin) {
        const { token, admin } = response.data.data;
        
        Modal.destroyAll();
        localStorage.setItem('adminToken', token);
        localStorage.setItem('adminUser', JSON.stringify(admin));
        localStorage.setItem(ADMIN_LAST_ACTIVITY_KEY, String(Date.now()));
        api.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        
        setUser(admin);
        setIsAuthenticated(true);
        
        console.log('Login successful');
        return { success: true };
      } else {
        console.error('Invalid credentials or insufficient permissions');
        console.error('Response data:', response.data);
        return { success: false, error: 'Invalid credentials or insufficient permissions' };
      }
    } catch (error) {
      console.error('Full error object:', error);
      console.error('Error response:', error.response);
      console.error('Error status:', error.response?.status);
      console.error('Error data:', error.response?.data);

      if (error.response?.data?.data?.requiresOtp) {
        return {
          success: false,
          requiresOtp: true,
          setupRequired: !!error.response?.data?.data?.setupRequired,
          verificationId: error.response?.data?.data?.verificationId,
          setupKey: error.response?.data?.data?.setupKey,
          otpAuthUrl: error.response?.data?.data?.otpAuthUrl,
          accountLabel: error.response?.data?.data?.accountLabel,
          issuer: error.response?.data?.data?.issuer,
          message: error.response?.data?.message || 'Authenticator code is required'
        };
      }
      
      const errorMessage = error.response?.data?.message || error.message || 'Login failed';
      console.error('Login error:', errorMessage);
      return { success: false, error: errorMessage };
    }
  };

  const logout = useCallback(() => {
    Modal.destroyAll();
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminUser');
    localStorage.removeItem(ADMIN_LAST_ACTIVITY_KEY);
    delete api.defaults.headers.common['Authorization'];
    setUser(null);
    setIsAuthenticated(false);
    console.log('Logged out successfully');
  }, []);

  const updateAdminProfile = useCallback((adminData) => {
    setUser((currentAdmin) => {
      const updatedAdmin = { ...currentAdmin, ...adminData };
      localStorage.setItem('adminUser', JSON.stringify(updatedAdmin));
      return updatedAdmin;
    });
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let timeoutId;
    let lastPersistedActivity = 0;
    let lastTimeoutReset = 0;
    const getLastActivity = () => {
      const storedActivity = Number(localStorage.getItem(ADMIN_LAST_ACTIVITY_KEY));
      const validStoredActivity = Number.isFinite(storedActivity) && storedActivity > 0
        ? storedActivity
        : 0;
      return Math.max(lastActivityRef.current, validStoredActivity);
    };
    const scheduleSignOut = () => {
      window.clearTimeout(timeoutId);
      const remainingTime = Math.max(
        0,
        ADMIN_INACTIVITY_TIMEOUT_MS - (Date.now() - getLastActivity())
      );
      timeoutId = window.setTimeout(() => {
        if (Date.now() - getLastActivity() >= ADMIN_INACTIVITY_TIMEOUT_MS) {
          logout();
          message.info('You have been signed out after 30 minutes of inactivity.');
        } else {
          scheduleSignOut();
        }
      }, remainingTime);
    };
    const recordActivity = () => {
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastPersistedActivity >= 10000) {
        localStorage.setItem(ADMIN_LAST_ACTIVITY_KEY, String(now));
        lastPersistedActivity = now;
      }
      if (now - lastTimeoutReset >= 1000) {
        lastTimeoutReset = now;
        scheduleSignOut();
      }
    };
    const handleStorageChange = (event) => {
      if (event.key === 'adminToken' && !event.newValue) {
        logout();
      } else if (event.key === ADMIN_LAST_ACTIVITY_KEY) {
        const sharedActivity = Number(event.newValue);
        if (Number.isFinite(sharedActivity) && sharedActivity > 0) {
          lastActivityRef.current = Math.max(lastActivityRef.current, sharedActivity);
          lastPersistedActivity = Math.max(lastPersistedActivity, sharedActivity);
        }
        scheduleSignOut();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleSignOut();
      }
    };
    const activityEvents = ['pointerdown', 'keydown', 'mousemove', 'scroll', 'touchstart'];

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, recordActivity, { passive: true });
    });
    window.addEventListener('storage', handleStorageChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!localStorage.getItem(ADMIN_LAST_ACTIVITY_KEY)) {
      const now = Date.now();
      lastActivityRef.current = now;
      localStorage.setItem(ADMIN_LAST_ACTIVITY_KEY, String(now));
      lastPersistedActivity = now;
    } else {
      lastActivityRef.current = Math.max(lastActivityRef.current, getLastActivity());
      lastPersistedActivity = getLastActivity();
    }
    scheduleSignOut();

    return () => {
      window.clearTimeout(timeoutId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, recordActivity);
      });
      window.removeEventListener('storage', handleStorageChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated, logout]);

  const value = {
    user,
    isAuthenticated,
    isLoading,
    login,
    logout,
    updateAdminProfile,
    checkAuthStatus
  };

  return (
    <AuthContext.Provider value={value}>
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

export default AuthContext;
