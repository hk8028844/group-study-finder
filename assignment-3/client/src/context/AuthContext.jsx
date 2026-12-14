import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, onSessionExpired, setCsrfToken } from "../api.js";

const AuthContext = createContext(null);

/** Who is logged in. Everything else in the app reads this through useAuth(). */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const apply = useCallback((data) => {
    setUser(data.user);
    setCsrfToken(data.csrfToken);
  }, []);

  const refresh = useCallback(async () => {
    try {
      apply(await api.me());
    } catch {
      apply({ user: null, csrfToken: null });   // the server is unreachable: browse as a guest
    }
    setReady(true);
  }, [apply]);

  useEffect(() => {
    onSessionExpired(refresh);
    refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      user,
      ready,
      isAdmin: user?.role === "admin",
      refresh,
      async login(username, password) {
        apply(await api.login(username, password));
      },
      async register(values) {
        apply(await api.register(values));
      },
      async logout() {
        await api.logout();
        apply({ user: null, csrfToken: null });
      },
    }),
    [user, ready, refresh, apply],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
