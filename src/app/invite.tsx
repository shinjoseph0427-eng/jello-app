import { Redirect, useLocalSearchParams } from 'expo-router';
import { Platform } from 'react-native';
import { WebInviteFallback } from '@/components/WebInviteFallback';

export default function InviteEntry() {
  const { token, group } = useLocalSearchParams<{ token?: string; group?: string }>();
  if (Platform.OS !== 'web' && typeof group === 'string' && group) {
    return <Redirect href={{ pathname: '/invite/group/[token]', params: { token: group } }} />;
  }
  if (Platform.OS === 'web' || typeof token !== 'string' || !token) {
    const appLink =
      typeof group === 'string' && group
        ? `jello://invite/group/${encodeURIComponent(group)}`
        : typeof token === 'string' && token
        ? `jello://invite/${encodeURIComponent(token)}`
        : null;
    return <WebInviteFallback appLink={appLink} />;
  }
  return <Redirect href={{ pathname: '/invite/[token]', params: { token } }} />;
}
