import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '../api/client';
import { disablePush } from '../lib/push';

// Rôles configurables (table dynamique côté serveur) — plus un enum figé, voir hooks/useRoles.ts.
export type UserRole = string;

export interface AuthUser {
  id: string;
  username: string;
  email?: string | null;
  name: string;
  role: UserRole;
  avatar?: string;
  permissions: string[];
}

interface AuthContextProps {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<{ requiresPasswordChange: boolean; token: string; user: AuthUser }>;
  logout: () => void;
  setUser: (user: AuthUser) => void;
  replaceToken: (token: string) => void;
  can: (permissionKey: string) => boolean;
}

const AuthContext = createContext<AuthContextProps | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('naturalodge_token');
    if (!token) {
      setIsLoading(false);
      return;
    }
    api.get<AuthUser>('/auth/me')
      .then((res) => setUser(res.data))
      .catch(() => localStorage.removeItem('naturalodge_token'))
      .finally(() => setIsLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const { data } = await api.post<{ token: string; user: AuthUser; requiresPasswordChange: boolean }>('/auth/login', { username, password });
    if (data.requiresPasswordChange) {
      return {
        requiresPasswordChange: true,
        token: data.token,
        user: data.user,
      };
    }
    localStorage.setItem('naturalodge_token', data.token);
    setUser(data.user);
    return {
      requiresPasswordChange: false,
      token: data.token,
      user: data.user,
    };
  }, []);

  const logout = useCallback(() => {
    setUser(null);
    // Unsubscribe this device from push first (needs the token), at most 3 s, then drop the token.
    void Promise.race([disablePush(), new Promise(resolve => setTimeout(resolve, 3000))])
      .finally(() => localStorage.removeItem('naturalodge_token'));
  }, []);

  const replaceToken = useCallback((token: string) => localStorage.setItem('naturalodge_token', token), []);

  const can = useCallback(
    (permissionKey: string) => user?.permissions.includes(permissionKey) ?? false,
    [user]
  );

  const value = useMemo(
    () => ({ user, isAuthenticated: !!user, isLoading, login, logout, setUser, replaceToken, can }),
    [user, isLoading, login, logout, replaceToken, can]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
