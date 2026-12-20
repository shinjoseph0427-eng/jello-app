import { Alert, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

export const moderationEnabled = process.env.EXPO_PUBLIC_CONTENT_MODERATION_ENABLED === 'true';
const policyVersion = 1;
const title = 'Allow safety checks?';
const disclosure = 'Jello sends submitted photos, including your profile photo, and chat text to OpenAI for safety checks. Voice recordings are sent for transcription, and the transcript is checked. You can withdraw permission in Privacy and safety.';
export const moderationConsentRequired = 'Allow safety checks in Privacy and safety to send this content.';

export async function hasModerationConsent(ownerId: string) {
  if (!supabase) throw new Error('Sign in required.');
  const { data, error } = await supabase.from('content_moderation_consents')
    .select('policy_version').eq('owner_id', ownerId).eq('policy_version', policyVersion).maybeSingle();
  if (error) throw error;
  return data?.policy_version === policyVersion;
}

export async function revokeModerationConsent(ownerId: string) {
  await writeConsent(ownerId, null);
}

async function writeConsent(ownerId: string, version: number | null) {
  if (!supabase) throw new Error('Sign in required.');
  const { error } = await supabase.rpc('set_content_moderation_consent', {
    expected_owner: ownerId,
    accepted_version: version,
  });
  if (error) throw error;
}

export async function allowModerationConsent(ownerId: string) {
  const allowed = Platform.OS === 'web'
    ? globalThis.confirm(`${title}\n\n${disclosure}`)
    : await new Promise<boolean>((resolve) => {
      Alert.alert(title, disclosure, [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Allow', onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
  if (allowed) await writeConsent(ownerId, policyVersion);
  return allowed;
}

export async function confirmModerationConsent(ownerId?: string) {
  if (!moderationEnabled) return;
  const owner = ownerId ?? (await supabase?.auth.getSession())?.data.session?.user.id;
  if (!owner) throw new Error('Sign in required.');
  if (await hasModerationConsent(owner)) return;
  if (!await allowModerationConsent(owner)) throw new Error(moderationConsentRequired);
}
