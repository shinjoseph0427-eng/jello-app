import { useLocalSearchParams } from 'expo-router';
import { Platform } from 'react-native';
import { FriendInviteView } from '@/components/FriendInviteView';
import { WebInviteFallback } from '@/components/WebInviteFallback';
import { acceptInviteCode, getInviteCode } from '@/features/jello/api';

// Reusable personal invite link: jellotwosides.com/i/<code>.
export default function InviteCodeScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const clean = typeof code === 'string' ? code.trim().toLowerCase() : undefined;
  if (Platform.OS === 'web')
    return <WebInviteFallback appLink={clean ? `jello://i/${encodeURIComponent(clean)}` : null} />;
  return <FriendInviteView inviteKey={clean} load={getInviteCode} accept={acceptInviteCode} returnTo={`/i/${clean ?? ''}`} />;
}
