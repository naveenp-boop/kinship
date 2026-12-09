import * as React from "react";
import { apiFetch } from "./api";
import type { SelfProfile } from "./types";

interface AuthContextValue {
  user: SelfProfile | null;
  demoEnabled: boolean;
  loading: boolean;
  refreshUser: () => Promise<SelfProfile | null>;
  setUser: React.Dispatch<React.SetStateAction<SelfProfile | null>>;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<SelfProfile | null>(null);
  const [demoEnabled, setDemoEnabled] = React.useState(false);
  const [loading, setLoading] = React.useState(true);

  const refreshUser = React.useCallback(async () => {
    try {
      const data = await apiFetch<{ user: SelfProfile | null; demoEnabled?: boolean }>(
        "/api/auth/me",
      );
      setUser(data.user);
      setDemoEnabled(Boolean(data.demoEnabled));
      return data.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = React.useCallback(async () => {
    await apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  const value = React.useMemo(
    () => ({ user, demoEnabled, loading, refreshUser, setUser, logout }),
    [user, demoEnabled, loading, refreshUser, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
