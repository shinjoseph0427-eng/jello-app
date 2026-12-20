import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { AmbientBackground } from './AmbientBackground';
import { InvitePaper } from './InvitePaper';
import { colors, paperHeadingFont } from '@/theme/tokens';

export const APP_STORE_URL = 'https://apps.apple.com/app/id6829979463';

/** What an invite link shows in a browser: open the app, or get it from the App Store. */
export function WebInviteFallback({ appLink }: { appLink: string | null }) {
  return (
    <View style={styles.page}>
      <AmbientBackground />
      <InvitePaper>
        <Link href="/" style={styles.mark}>jello</Link>
        <Text accessibilityRole="header" style={styles.title}>
          {appLink ? 'A friend invited you to jello.' : 'This invite link is incomplete.'}
        </Text>
        <Text style={styles.copy}>
          {appLink
            ? 'Already have jello? Open it to add your friend. New here? Get the app, sign in, then tap the link again.'
            : 'Ask your friend to send their invite link again.'}
        </Text>
        {appLink && <Link href={appLink as never} style={styles.primary}>Open jello</Link>}
        <Link href={APP_STORE_URL as never} style={appLink ? styles.secondary : styles.primary}>Download on the App Store</Link>
        <Link href="/support" style={styles.help}>Get help with your invite</Link>
      </InvitePaper>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center', padding: 28 },
  mark: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -1, textDecorationLine: 'none' },
  title: { color: colors.text, fontFamily: paperHeadingFont, fontSize: 28, fontWeight: '700', textAlign: 'center', marginTop: 14 },
  copy: { color: colors.secondary, fontSize: 16, lineHeight: 24, textAlign: 'center', marginTop: 10, maxWidth: 420 },
  primary: {
    backgroundColor: colors.text, color: '#FFFFFF', borderRadius: 28, paddingHorizontal: 24, paddingVertical: 14,
    marginTop: 24, fontWeight: '700', textDecorationLine: 'none', overflow: 'hidden',
  },
  secondary: {
    backgroundColor: colors.surface, color: colors.text, borderRadius: 28, paddingHorizontal: 24, paddingVertical: 14,
    marginTop: 12, fontWeight: '700', textDecorationLine: 'none', overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline,
  },
  help: { color: colors.secondary, marginTop: 18, textDecorationLine: 'underline' },
});
