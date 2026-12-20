import { Link, Redirect, useLocalSearchParams } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { InvitePaper } from '@/components/InvitePaper';
import { paperHeadingFont } from '@/theme/tokens';

export default function InviteEntry() {
  const { token, group } = useLocalSearchParams<{ token?: string; group?: string }>();
  if (Platform.OS !== 'web' && typeof group === 'string' && group) {
    return <Redirect href={{ pathname: '/invite/group/[token]', params: { token: group } }} />;
  }
  if (Platform.OS === 'web' || typeof token !== 'string' || !token) {
    const appLink =
      typeof group === 'string' && group
        ? (`jello://invite/group/${encodeURIComponent(group)}` as const)
        : typeof token === 'string' && token
        ? (`jello://invite/${encodeURIComponent(token)}` as const)
        : null;
    return (
      <View style={styles.page}>
        <InvitePaper>
          <Link href="/" style={styles.mark}>
            JELLO
          </Link>
          <Text accessibilityRole="header" style={styles.title}>
            {appLink ? 'A friend invited you to Jello.' : 'This invite link is incomplete.'}
          </Text>
          <Text style={styles.copy}>
            {appLink
              ? 'Open Jello on your iPhone to accept the invitation. If the app is not installed, check with the friend who invited you.'
              : 'Ask your friend to send a new invitation from Jello.'}
          </Text>
          {appLink && (
            <Link href={appLink} style={styles.open}>
              Open Jello
            </Link>
          )}
          <Link href="/support" style={styles.help}>
            Get help with your invite
          </Link>
        </InvitePaper>
      </View>
    );
  }
  return <Redirect href={{ pathname: '/invite/[token]', params: { token } }} />;
}
const styles = StyleSheet.create({
  page: {
    flex: 1,
    minHeight: '100%',
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  mark: { color: '#FFFFFF', fontSize: 26, fontWeight: '900' },
  title: {
    color: '#FFFFFF',
    fontFamily: paperHeadingFont,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 14,
  },
  copy: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 420,
  },
  open: {
    backgroundColor: '#161616',
    color: '#FFFFFF',
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingVertical: 14,
    marginTop: 24,
    fontWeight: '800',
  },
  help: { color: '#FFFFFF', marginTop: 18, textDecorationLine: 'underline' },
});
