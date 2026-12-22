import { Link, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingsAction } from './SettingsAction';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme/tokens';
import { AmbientBackground } from './AmbientBackground';

const supportEmail = 'jelloapp.support@gmail.com';

type Section = { title: string; paragraphs: string[] };

export function LegalPage({
  title,
  summary,
  sections,
}: {
  title: string;
  summary: string;
  sections: Section[];
}) {
  const insets = useSafeAreaInsets();
  const native = Platform.OS !== 'web';
  return (
    <View style={styles.page}>
    <AmbientBackground />
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.shell, native && { paddingTop: insets.top }]}>
      {native && (
        <View style={styles.back}>
          <SettingsAction label="Back" icon="chevron.left"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
      )}
      <View style={styles.nav}>
        <Link href="/" accessibilityLabel="Jello home" style={styles.brand}>
          JELLO
        </Link>
        <View style={styles.links}>
          <Link href="/support" style={styles.navLink}>
            Support
          </Link>
          <Link href="/privacy" style={styles.navLink}>
            Privacy
          </Link>
          <Link href="/terms" style={styles.navLink}>
            Terms
          </Link>
        </View>
      </View>
      <View style={styles.hero}>
        <Text accessibilityRole="header" aria-level={1} style={styles.title}>
          {title}
        </Text>
        <Text style={styles.summary}>{summary}</Text>
        <Text style={styles.updated}>Effective November 2, 2026</Text>
      </View>
      <View style={styles.document}>
        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text accessibilityRole="header" aria-level={2} style={styles.sectionTitle}>
              {section.title}
            </Text>
            {section.paragraphs.map((paragraph) => (
              <Text key={paragraph} style={styles.body}>
                {paragraph}
              </Text>
            ))}
          </View>
        ))}
      </View>
      <View style={styles.footer}>
        <Text style={styles.footerText}>Jello Thread — How far can 3 seconds go?</Text>
        {Platform.OS === 'web' ? (
          <Link href={`mailto:${supportEmail}`} style={styles.emailLink}>
            {supportEmail}
          </Link>
        ) : (
          <Text
            accessibilityRole="link"
            onPress={() => void Linking.openURL(`mailto:${supportEmail}`)}
            style={styles.emailLink}
          >
            {supportEmail}
          </Text>
        )}
      </View>
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  scroll: { flex: 1 },
  shell: {
    width: '100%',
    maxWidth: 920,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingBottom: 72,
  },
  back: { minHeight: 56, justifyContent: 'center', alignItems: 'flex-start' },
  nav: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  brand: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -1.5,
    textDecorationLine: 'none',
  },
  links: { flexDirection: 'row', gap: 22 },
  navLink: { color: colors.text, fontSize: 14, fontWeight: '700', textDecorationLine: 'none' },
  hero: { paddingTop: 74, paddingBottom: 54, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  title: {
    color: colors.text,
    fontSize: 48,
    lineHeight: 54,
    letterSpacing: -2.2,
    fontWeight: '800',
    maxWidth: 700,
  },
  summary: { color: colors.secondary, fontSize: 19, lineHeight: 29, maxWidth: 660, marginTop: 18 },
  updated: { color: colors.secondary, fontSize: 13, marginTop: 24 },
  document: { paddingTop: 30 },
  section: { paddingVertical: 27, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  sectionTitle: {
    color: colors.text,
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  body: { color: colors.text, fontSize: 16, lineHeight: 26, maxWidth: 730, marginBottom: 10 },
  footer: { paddingTop: 34, gap: 6 },
  footerText: { color: colors.secondary, fontSize: 13 },
  emailLink: { color: colors.text, fontSize: 14, textDecorationLine: 'underline' },
});
