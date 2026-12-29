import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { AuthUser, NotificationItem } from '../lib/types';
import { toast } from 'sonner';

interface AuthContextValue {
  user: AuthUser | null;
  notifications: NotificationItem[];
  unreadCount: number;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: {
    email: string;
    password: string;
    name: string;
    phone: string;
    role: 'buyer' | 'admin';
    storeName?: string;
    storeCity?: string;
  }) => Promise<AuthUser>;
  /** Membuat dapur contoh baru dan masuk ke dalamnya; dapur contoh sebelumnya dihapus. */
  startTrial: () => Promise<void>;
  logout: () => void;
  refreshNotifications: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [ready, setReady] = useState(false);

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      return;
    }
    try {
      const data = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
      setNotifications(data.notifications);
    } catch {
      // Ignore transient notification fetch errors
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }
    void refreshNotifications();
    const timer = window.setInterval(() => {
      void refreshNotifications();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [user, refreshNotifications]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const res = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      name: string;
      phone: string;
      role: 'buyer' | 'admin';
      storeName?: string;
      storeCity?: string;
    }): Promise<AuthUser> => {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const startTrial = useCallback(async () => {
    const res = await apiFetch<{ user: AuthUser }>('/api/trial/start', { method: 'POST' });
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    void apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {
      toast.error('Gagal keluar. Periksa koneksi, lalu coba lagi.');
    });
    setUser(null);
    setNotifications([]);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiFetch<{ user: AuthUser | null }>('/api/auth/me');
      setUser(res.user);
    } catch {
      // Gangguan jaringan sesaat tidak boleh membuat pengguna keluar
    }
  }, []);

  // Pulihkan login setelah halaman di-refresh
  useEffect(() => {
    void refreshUser().finally(() => setReady(true));
  }, [refreshUser]);

  const markAllNotificationsRead = useCallback(async () => {
    if (!user) return;
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  }, [user]);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  return (
    <AuthContext.Provider
      value={{
        user,
        notifications,
        unreadCount,
        login,
        register,
        startTrial,
        logout,
        refreshNotifications,
        markAllNotificationsRead,
        refreshUser,
      }}
    >
      {/* Tunggu pengecekan login supaya halaman tidak sempat menampilkan "silakan masuk" */}
      {ready ? children : <div className="min-h-screen bg-canvas" aria-busy="true" />}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
