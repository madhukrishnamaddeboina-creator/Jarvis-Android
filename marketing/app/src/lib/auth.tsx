import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';

interface AuthState {
  session: Session | null;
  user: User | null;
  isAdmin: boolean;
  authReady: boolean;
  adminChecked: boolean;
  signOut: () => Promise<void>;
  refreshAdmin: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [adminChecked, setAdminChecked] = useState(false);

  async function checkAdmin(u: User | null) {
    if (!u) {
      setIsAdmin(false);
      setAdminChecked(true);
      return;
    }
    // Defense in depth: query own admin row. RLS also restricts.
    const { data, error } = await supabase
      .from('admins')
      .select('user_id')
      .eq('user_id', u.id)
      .maybeSingle();
    if (error) {
      // Fail closed.
      console.error('admin check failed', error.message);
      setIsAdmin(false);
    } else {
      setIsAdmin(Boolean(data?.user_id));
    }
    setAdminChecked(true);
  }

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      setAuthReady(true);
      await checkAdmin(data.session?.user ?? null);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setAuthReady(true);
      // Re-check admin on auth changes.
      void checkAdmin(nextSession?.user ?? null);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user,
      isAdmin,
      authReady,
      adminChecked,
      signOut: async () => {
        await supabase.auth.signOut();
      },
      refreshAdmin: async () => {
        await checkAdmin(user);
      },
    }),
    [session, user, isAdmin, authReady, adminChecked],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
