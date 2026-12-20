import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { track } from '@/lib/analytics';

// First-jello guide state, per user and per device.
// active    → coach marks run on the camera screen (set when onboarding finishes)
// skipped   → coach marks hidden; a light nudge stays on the camera until the first jello is sent
// completed → never shown again
// No record → existing users; nothing is shown.
export type GuideStatus = 'active' | 'skipped' | 'completed';
export type GuideStep = 1 | 2 | 3 | 4;

const key = (userId: string) => `jello.first-jello-guide.${userId}`;

export async function getGuideStatus(userId: string): Promise<GuideStatus | null> {
  const value = await AsyncStorage.getItem(key(userId)).catch(() => null);
  return value === 'active' || value === 'skipped' || value === 'completed' ? value : null;
}

async function setGuideStatus(userId: string, status: GuideStatus) {
  await AsyncStorage.setItem(key(userId), status).catch(() => undefined);
}

export async function startFirstJelloGuide(userId: string) {
  if (await getGuideStatus(userId)) return;
  await setGuideStatus(userId, 'active');
  track('first_jello_guide_started');
}

export function useFirstJelloGuide(userId: string | undefined) {
  const [status, setStatus] = useState<GuideStatus | null>(null);
  const [step, setStep] = useState<GuideStep>(1);

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let cancelled = false;
    void getGuideStatus(userId).then((next) => {
      if (cancelled) return;
      setStatus(next);
      if (next === 'active') track('first_jello_guide_step_1');
    });
    return () => { cancelled = true; };
  }, [userId]));

  const goTo = (next: GuideStep) => {
    if (status !== 'active' || next <= step) return;
    track(`first_jello_guide_step_${next}`);
    setStep(next);
  };

  return {
    status,
    /** Current coach mark, or null when the guide isn't running. */
    step: status === 'active' ? step : null,
    /** Show the light "send your first jello" nudge. */
    showNudge: status === 'skipped',
    goTo,
    skip: () => {
      if (!userId || status !== 'active') return;
      track('first_jello_guide_skipped', { step });
      setStatus('skipped');
      void setGuideStatus(userId, 'skipped');
    },
    /**
     * Call after any successful send. Returns true if this was the user's first jello
     * (guide active or skipped), so the caller can celebrate.
     */
    completeFirstSend: () => {
      if (!userId || (status !== 'active' && status !== 'skipped')) return false;
      track('first_jello_guide_completed', { via: status === 'active' ? 'guide' : 'after_skip' });
      setStatus('completed');
      void setGuideStatus(userId, 'completed');
      return true;
    },
  };
}
