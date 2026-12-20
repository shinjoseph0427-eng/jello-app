import { useLocalSearchParams } from 'expo-router';
import { FriendInviteView } from '@/components/FriendInviteView';
import { acceptFriendInvite, getFriendInvite } from '@/features/jello/api';

// One-time invite links from older versions keep working.
export default function InviteTokenScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <FriendInviteView inviteKey={token} load={getFriendInvite} accept={acceptFriendInvite} returnTo={`/invite/${token}`} />;
}
