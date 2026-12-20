import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearPhotoAccessCache, getMyProfile, type Friend } from '@/features/jello/api';
import { supabase } from '@/lib/supabase';
import { refreshPushTokenIfGranted } from '@/features/notifications/push';
import { clearPhotoOutbox, setPhotoOutboxUser } from '@/features/jello/photoOutbox';
import { onClipSettled, setClipOutboxUser } from '@/features/clips/outbox';
import { wipeMediaCaches } from '@/lib/media';
import { dropSnapshot, persistSnapshots, restoreSnapshot } from '@/lib/queryPersistence';

type AuthValue = {
  session: Session | null;
  loading: boolean;
  profile: Friend | null;
  profileLoading: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue>({ session: null, loading: true, profile: null, profileLoading: true, refreshProfile: async () => undefined, signOut: async () => undefined });

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [profile, setProfile] = useState<Friend | null>(null);
  const [profileLoading, setProfileLoading] = useState(Boolean(supabase));

  const queryClient = useQueryClient();
  const activeUserId = useRef<string | null>(null);
  const profileRequest = useRef(0);
  const userId = session?.user.id ?? null;

  const loadProfile = useCallback(async (ownerId: string | null) => {
    if (!ownerId || ownerId !== activeUserId.current) return;
    const request = ++profileRequest.current;
    const isCurrent = () => request === profileRequest.current;
    setProfileLoading(true);
    try {
      const next = await getMyProfile();
      if (isCurrent()) setProfile(next);
    } catch {
      if (isCurrent()) setProfile(null);
    } finally {
      if (isCurrent()) setProfileLoading(false);
    }
  }, []);
  const refreshProfile = useCallback(() => loadProfile(userId), [loadProfile, userId]);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      if (activeUserId.current !== nextUserId) {
        const previousUserId = activeUserId.current;
        activeUserId.current = nextUserId;
        profileRequest.current += 1;
        queryClient.clear();
        // Signed out (or switched accounts): nothing of the previous account stays on the device.
        if (previousUserId) {
          void dropSnapshot(previousUserId);
          void wipeMediaCaches();
        }
        clearPhotoAccessCache();
        setPhotoOutboxUser(nextUserId);
        setClipOutboxUser(nextUserId);
        setProfile(null);
        setProfileLoading(Boolean(nextUserId));
      }
      setSession(nextSession);
      setLoading(false);
      if (!nextUserId) setProfileLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  // A clip landed (or was dropped): refresh the Thread it went to and the feed, so the screen
  // shows the server's truth instead of the optimistic state.
  useEffect(() => onClipSettled((destinations) => {
    if (destinations.chainId) void queryClient.invalidateQueries({ queryKey: ['chain', destinations.chainId] });
    if (destinations.chainId || destinations.threadStart) void queryClient.invalidateQueries({ queryKey: ['chains'] });
  }), [queryClient]);

  // Per-account snapshot: restore on sign-in, keep it current while signed in.
  useEffect(() => {
    if (!userId) return;
    void restoreSnapshot(queryClient, userId);
    return persistSnapshots(queryClient, userId);
  }, [queryClient, userId]);

  useEffect(() => {
    if (!userId) return;
    void Promise.resolve().then(() => loadProfile(userId));
    void refreshPushTokenIfGranted().catch(() => undefined);
  }, [loadProfile, userId]);

  const value = useMemo<AuthValue>(() => ({
    session,
    loading,
    profile,
    profileLoading,
    refreshProfile,
    signOut: async () => { if (supabase) await supabase.auth.signOut(); else await clearPhotoOutbox(); },
  }), [session, loading, profile, profileLoading, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }
