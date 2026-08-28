import React, { createContext, useContext, useState, useEffect } from "react";
import { api, AppAPIError } from "@/lib/api";
import { User } from "@/lib/types";

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isVaultInitialized: boolean | null;
  login: (email: string, pass: string) => Promise<void>;
  logout: () => Promise<void>;
  setupVault: (email: string, pass: string) => Promise<string[]>;
  checkSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isVaultInitialized, setIsVaultInitialized] = useState<boolean | null>(null);

  const checkStatusAndSession = async () => {
    setIsLoading(true);
    try {
      // 1. Check if vault is initialized
      const statusRes = await api.auth.getStatus();
      setIsVaultInitialized(statusRes.initialized);

      if (statusRes.initialized) {
        // 2. Check active session cookie
        try {
          const sessionRes = await api.auth.getSession();
          if (sessionRes.authenticated && sessionRes.user) {
            setUser(sessionRes.user);
          } else {
            setUser(null);
          }
        } catch {
          setUser(null);
        }
      }
    } catch (err) {
      console.error("Failed to connect to SecureVault backend:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    checkStatusAndSession();
  }, []);

  const login = async (email: string, pass: string) => {
    const res = await api.auth.login(email, pass);
    setUser(res.user);
  };

  const setupVault = async (email: string, pass: string): Promise<string[]> => {
    const res = await api.auth.setup(email, pass);
    setUser(res.user);
    setIsVaultInitialized(true);
    return res.recovery_codes;
  };

  const logout = async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        isVaultInitialized,
        login,
        logout,
        setupVault,
        checkSession: checkStatusAndSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
