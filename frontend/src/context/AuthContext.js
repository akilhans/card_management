import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext();

// Saytga 30 daqiqa tegilmasa, tizimdan avtomatik chiqariladi
const IDLE_LIMIT_MS = 30 * 60 * 1000;
const CHECK_EVERY_MS = 30 * 1000;
const ACTIVITY_KEY = 'lastActivity';

const readLastActivity = () => {
  const v = Number(localStorage.getItem(ACTIVITY_KEY));
  return Number.isFinite(v) && v > 0 ? v : 0;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem(ACTIVITY_KEY);
    setUser(null);
  }, []);

  // Sahifa ochilganda: saqlangan kirish bor bo'lsa va 30 daqiqadan ko'p vaqt o'tgan bo'lsa, qayta login so'raladi
  useEffect(() => {
    const stored = localStorage.getItem('user');
    if (stored) {
      const last = readLastActivity();
      if (last && Date.now() - last > IDLE_LIMIT_MS) {
        logout();
      } else {
        try {
          setUser(JSON.parse(stored));
          localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
        } catch {
          logout();
        }
      }
    }
    setLoading(false);
  }, [logout]);

  // Sayt ochiq turganda: harakat bo'lmasa vaqtni sanaydi
  useEffect(() => {
    if (!user) return undefined;

    let lastWrite = 0;
    const touch = () => {
      const now = Date.now();
      if (now - lastWrite > 5000) {
        lastWrite = now;
        localStorage.setItem(ACTIVITY_KEY, String(now));
      }
    };
    const checkIdle = () => {
      const last = readLastActivity();
      if (last && Date.now() - last > IDLE_LIMIT_MS) logout();
    };
    const onStorage = (e) => {
      if (e.key === 'user' && !e.newValue) setUser(null); // boshqa varaqda chiqilgan bo'lsa
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((name) => window.addEventListener(name, touch, { passive: true }));
    document.addEventListener('visibilitychange', checkIdle);
    window.addEventListener('storage', onStorage);
    const timer = setInterval(checkIdle, CHECK_EVERY_MS);

    return () => {
      events.forEach((name) => window.removeEventListener(name, touch));
      document.removeEventListener('visibilitychange', checkIdle);
      window.removeEventListener('storage', onStorage);
      clearInterval(timer);
    };
  }, [user, logout]);

  const login = (userData, token) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    setUser(userData);
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
