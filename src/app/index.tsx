import { Link, Redirect } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { useAuth } from '@/features/auth/AuthProvider';
import LandingMesh from '@/components/LandingMesh';
import { AmbientBackground } from '@/components/AmbientBackground';
import { colors } from '@/theme/tokens';

import { APP_STORE_URL } from '@/components/WebInviteFallback';

const memories = [
  {
    title: 'One more song',
    first: require('../../assets/images/memories/1288.jpg'),
    second: require('../../assets/images/memories/1287.jpg'),
  },
  {
    title: 'Holiday roll',
    first: require('../../assets/images/memories/1285.jpg'),
    second: require('../../assets/images/memories/1296.jpg'),
  },
  {
    title: 'The good kind of blur',
    first: require('../../assets/images/memories/1294.jpg'),
    second: require('../../assets/images/memories/1295.jpg'),
  },
] as const;

function PhoneMoment({ compact }: { compact: boolean }) {
  const [frame, setFrame] = useState(0);
  const memory = memories[frame] ?? memories[0];
  const [revealed, setRevealed] = useState(false);
  const [reveal] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const target = revealed ? 1 : 0;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      reveal.setValue(target);
      return;
    }
    const animation = Animated.spring(reveal, {
      toValue: target,
      damping: 16,
      stiffness: 120,
      mass: 0.7,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [reveal, revealed]);
  const replyWidth = reveal.interpolate({ inputRange: [0, 1], outputRange: ['0%', '50%'] });
  const promptOpacity = reveal.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 0, 0] });
  return (
    <View testID="jello-phone" style={[styles.phone, compact && styles.phoneCompact]}>
      <View testID="jello-status" style={styles.phoneBar} aria-hidden>
        <Text style={styles.phoneName}>9:41</Text>
        <View testID="jello-island" />
        <Text style={styles.phoneName}>▰</Text>
      </View>
      <Pressable
        testID="jello-reveal"
        accessibilityRole="button"
        accessibilityState={{ expanded: revealed }}
        accessibilityLabel={revealed ? 'Hide what your friend shared' : 'Reveal what your friend shared'}
        onPress={() => setRevealed((v) => !v)}
        style={styles.moment}
      >
        <View style={styles.yourPhoto}>
          <Image source={memory.first} style={StyleSheet.absoluteFill} contentFit="cover" />
          <Text style={styles.photoLabel}>you</Text>
        </View>
        <Animated.View style={[styles.theirPhoto, { width: replyWidth }]}>
          <Image source={memory.second} style={StyleSheet.absoluteFill} contentFit="cover" />
          <Text style={[styles.photoLabel, styles.theirLabel]}>them</Text>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[styles.revealPrompt, { opacity: promptOpacity }]}
        >
          <Text style={styles.revealPromptText}>See their moment</Text>
        </Animated.View>
      </Pressable>
      <View testID="jello-phone-caption" style={styles.phoneCaptionRow}>
        <View>
          <Text style={styles.phoneCaption}>{memory.title}</Text>
          <Text style={styles.phoneSubcaption}>
            {revealed ? 'Different places. Same moment.' : 'A moment, together'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next memory"
          onPress={() => {
            setRevealed(false);
            reveal.setValue(0);
            setFrame((current) => (current + 1) % memories.length);
          }}
          style={({ pressed }) => [styles.jellyButton, pressed && styles.pressed]}
        >
          <Text style={styles.jellyButtonText}>→</Text>
        </Pressable>
      </View>
      <View testID="jello-app-grid" aria-hidden>
        {['✿', '♫', '▣', '✉'].map((icon) => (
          <Text key={icon}>{icon}</Text>
        ))}
      </View>
    </View>
  );
}

function StepCard({
  title,
  copy,
  number,
  photo,
}: {
  title: string;
  copy: string;
  number: number;
  photo: string;
}) {
  return (
    <View style={styles.stepCard}>
      <Text testID="jello-step-number" style={styles.stepSymbol}>
        {number}
      </Text>
      <Text
        accessibilityRole="header"
        aria-level={3}
        testID="jello-section-title"
        style={styles.stepTitle}
      >
        {title}
      </Text>
      <Text style={styles.stepCopy}>{copy}</Text>
      <Image
        source={photo}
        testID="jello-step-print"
        style={{ width: 148, height: 112 }}
        contentFit="cover"
      />
    </View>
  );
}

function jumpToSection(event: { preventDefault(): void }, id: 'how-it-works') {
  const section = document.getElementById(id);
  if (!section) return;
  event.preventDefault();
  if (window.location.hash !== `#${id}`) window.location.hash = id;
  section.scrollIntoView({ block: 'start' });
}

function WebHome() {
  const { width } = useWindowDimensions();
  const compact = width < 780;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.pageContent}>
      <View testID="jello-nav" style={[styles.nav, compact && styles.navCompact]}>
        <Link href="/" testID="jello-brand" style={styles.brand} accessibilityLabel="Jello home">
          <Image
            source={require('../../assets/images/jello-onboarding-wordmark.png')}
            tintColor="#171717"
            style={styles.brandImage}
            contentFit="contain"
          />
        </Link>
        <View testID="jello-nav-links" style={styles.navLinks}>
          <Link
            href={APP_STORE_URL}
            accessibilityLabel="Download on the App Store"
            style={styles.navButton}
          >
            DOWNLOAD
          </Link>
          <Link
            href="/#how-it-works"
            onPress={(event) => jumpToSection(event, 'how-it-works')}
            style={styles.navLink}
          >
            HOW IT WORKS
          </Link>
          <Link href="/privacy" style={styles.navLink}>
            PRIVACY
          </Link>
        </View>
      </View>
      <View testID="jello-hero" style={[styles.hero, compact && styles.heroCompact]}>
        <LandingMesh />
        <View testID="jello-hero-copy" style={[styles.heroCopy, compact && styles.heroCopyCompact]}>
          <Text
            testID="jello-vintage-title"
            accessibilityRole="header"
            aria-level={1}
            style={[styles.heroTitle, compact && styles.heroTitleCompact]}
          >
            Life in{'\n'}3 seconds.
          </Text>
          <Text style={styles.heroBody}>Capture little moments. Relive them together.</Text>
          <Link href={APP_STORE_URL} testID="jello-hero-download" style={styles.lightButton}>
            Download on the App Store
          </Link>
        </View>
        <View
          testID="jello-photo-stage"
          style={[styles.heroVisual, compact && styles.heroVisualCompact]}
        >
          <PhoneMoment compact={compact} />
        </View>
      </View>
      <View nativeID="how-it-works" style={[styles.intro, compact && styles.introCompact]}>
        <Text
          accessibilityRole="header"
          aria-level={2}
          testID="jello-section-title"
          style={[styles.introTitle, compact && styles.introTitleCompact]}
        >
          How it works
        </Text>
        <View style={styles.introCopyWrap}>
          <Text style={[styles.introCopy, compact && styles.introCopyCompact]}>
            Record 3 seconds of your day and share it with friends or a private group. Everyone adds theirs, and jello keeps it together.
          </Text>
          <Text style={styles.introSmall}>
            Every day and every week, Rewind turns your group’s clips into a short recap you can relive.
          </Text>
        </View>
      </View>
      <View testID="jello-steps" style={[styles.steps, compact && styles.stepsCompact]}>
        <StepCard
          number={1}
          photo="/landing/matte-dance.jpg"
          title="Live it"
          copy="Three honest seconds of whatever is happening right now."
        />
        <StepCard
          number={2}
          photo="/landing/matte-window.jpg"
          title="Share it"
          copy="Choose friends or a group. Your clips stay with the people you pick."
        />
        <StepCard
          number={3}
          photo="/landing/matte-holiday.jpg"
          title="Rewind it"
          copy="Look back on the week together with Rewind."
        />
      </View>
      <View
        testID="jello-private-section"
        style={[styles.promise, compact && styles.promiseCompact]}
      >
        <View style={[styles.promiseCopy, compact && styles.promiseCopyCompact]}>
          <Text
            accessibilityRole="header"
            aria-level={2}
            testID="jello-section-title"
            style={[styles.promiseTitle, compact && styles.promiseTitleCompact]}
          >
            Made for people you actually know.
          </Text>
          <Text style={styles.promiseBody}>
            No public scorecard. No performance. Just three shared seconds that feel like hearing from
            someone.
          </Text>
          <View style={styles.promiseList}>
            <Text style={styles.promiseItem}>● Moments begin private</Text>
            <Text style={styles.promiseItem}>● You choose who sees every clip</Text>
            <Text style={styles.promiseItem}>● Block, report, or delete anytime</Text>
          </View>
          <Link href="/privacy" style={styles.textLink}>
            See how privacy works
          </Link>
        </View>
      </View>
      <View nativeID="get-jello" style={[styles.finalCta, compact && styles.finalCtaCompact]}>
        <Image
          source={require('../../assets/images/jello-onboarding-wordmark.png')}
          tintColor="#171717"
          style={styles.finalLogo}
          contentFit="contain"
        />
        <Text
          accessibilityRole="header"
          aria-level={2}
          testID="jello-section-title"
          style={[styles.finalTitle, compact && styles.finalTitleCompact]}
        >
          Everyday moments with your favorite people.
        </Text>
        <Link href={APP_STORE_URL} style={styles.lightButton}>
          Download on the App Store
        </Link>
      </View>
      <View testID="jello-photo-footer" style={[styles.footer, compact && styles.footerCompact]}>
        <Text style={styles.footerTagline}>Live it. Share it. Rewind it.</Text>
        <View style={styles.footerLinks}>
          <Link href="/support" style={styles.footerLink}>
            Support
          </Link>
          <Link href="/privacy" style={styles.footerLink}>
            Privacy
          </Link>
          <Link href="/terms" style={styles.footerLink}>
            Terms
          </Link>
        </View>
        <Text style={styles.copyright}>© 2026 Jello Thread</Text>
      </View>
    </ScrollView>
  );
}

export default function Index() {
  const { session, loading } = useAuth();
  if (Platform.OS === 'web') return <WebHome />;
  if (loading)
    return (
      <View style={styles.loading}>
        <AmbientBackground />
        <ActivityIndicator color={colors.apricot} />
      </View>
    );
  return <Redirect href={session ? '/(tabs)' : '/auth/welcome'} />;
}

const ink = '#171717',
  cream = '#FAF9F6',
  coral = '#171717',
  butter = '#F3F1EC',
  muted = '#6F6C67',
  rule = '#DDD9D2';
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: cream },
  pageContent: { minHeight: '100%' },
  nav: {
    height: 84,
    paddingHorizontal: '5%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: cream,
    borderBottomWidth: 1,
    borderBottomColor: rule,
  },
  navCompact: { height: 70, paddingHorizontal: 18 },
  brand: { width: 112, height: 44 },
  brandImage: { width: 112, height: 44 },
  navLinks: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  navLink: { color: ink, fontSize: 14, fontWeight: '700', textDecorationLine: 'none' },
  navButton: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    textDecorationLine: 'none',
    backgroundColor: ink,
    borderRadius: 99,
    paddingVertical: 12,
    paddingHorizontal: 20,
    overflow: 'hidden',
  },
  hero: {
    minHeight: 770,
    paddingHorizontal: '6%',
    paddingBottom: 45,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: '#1C1C1E',
  },
  heroCompact: {
    paddingHorizontal: 18,
    paddingTop: 62,
    paddingBottom: 55,
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  heroCopy: { width: '49%', paddingRight: '4%', zIndex: 2 },
  heroCopyCompact: { width: '100%', paddingRight: 0, alignItems: 'center' },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 72,
    lineHeight: 78,
    letterSpacing: -5.2,
    fontWeight: '700',
    maxWidth: 720,
  },
  heroTitleCompact: {
    fontSize: 48,
    lineHeight: 48,
    letterSpacing: -2.9,
    textAlign: 'center',
    maxWidth: 520,
  },
  heroBody: { color: '#FFFFFF', fontSize: 18, lineHeight: 28, maxWidth: 510, marginTop: 28 },
  heroBodyCompact: {
    fontSize: 16,
    lineHeight: 25,
    marginTop: 20,
    textAlign: 'center',
    maxWidth: 470,
  },
  heroActions: { alignItems: 'flex-start', marginTop: 34, gap: 13 },
  heroActionsCompact: { alignItems: 'center', marginTop: 28 },
  primaryButton: {
    backgroundColor: coral,
    color: '#FFFFFF',
    borderRadius: 99,
    paddingVertical: 17,
    paddingHorizontal: 25,
    overflow: 'hidden',
    fontSize: 15,
    fontWeight: '900',
    textDecorationLine: 'none',
  },
  actionNote: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  heroVisual: {
    width: '51%',
    minHeight: 690,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  heroVisualCompact: { width: '100%', minHeight: 540, marginTop: 30 },
  scrollCue: { position: 'absolute', bottom: 17, left: 0, right: 0, alignItems: 'center' },
  scrollCueText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  phone: {
    width: 310,
    height: 585,
    padding: 10,
    backgroundColor: '#1C1C1E',
    borderRadius: 43,
    borderWidth: 2,
    borderColor: ink,
    shadowColor: ink,
    shadowOffset: { width: 13, height: 16 },
    shadowOpacity: 0.22,
    shadowRadius: 0,
    elevation: 12,
    transform: [{ rotate: '-2deg' }],
    zIndex: 2,
  },
  phoneCompact: { width: 265, height: 500, borderRadius: 38 },
  phoneBar: { height: 52, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: butter,
    borderWidth: 1,
    borderColor: ink,
  },
  avatarText: { color: ink, fontSize: 12, fontWeight: '900' },
  phoneMeta: { flex: 1, marginLeft: 8 },
  phoneName: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  phoneDate: { color: '#FFFFFF', fontSize: 9, marginTop: 1 },
  phoneMenu: { color: '#FFFFFF', fontSize: 12, letterSpacing: 1 },
  moment: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 29,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: ink,
    backgroundColor: '#50657A',
  },
  yourPhoto: { width: '100%', height: '100%', backgroundColor: '#2B2533', overflow: 'hidden' },
  theirPhoto: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#667E9A',
    overflow: 'hidden',
    borderLeftWidth: 1.5,
    borderLeftColor: ink,
  },
  sunsetSun: {
    width: 65,
    height: 65,
    borderRadius: 33,
    backgroundColor: '#2B2533',
    position: 'absolute',
    top: 75,
    left: 24,
  },
  sunsetSea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '48%',
    backgroundColor: '#4A7E8C',
  },
  sunsetRail: {
    position: 'absolute',
    left: 20,
    bottom: 53,
    width: 100,
    height: 5,
    backgroundColor: ink,
    transform: [{ rotate: '-8deg' }],
  },
  moon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2B2533',
    position: 'absolute',
    top: 62,
    right: 28,
  },
  cityOne: {
    position: 'absolute',
    left: 10,
    bottom: 0,
    width: 36,
    height: 135,
    backgroundColor: '#263647',
  },
  cityTwo: {
    position: 'absolute',
    left: 51,
    bottom: 0,
    width: 48,
    height: 91,
    backgroundColor: '#344A5D',
  },
  cityThree: {
    position: 'absolute',
    left: 105,
    bottom: 0,
    width: 40,
    height: 165,
    backgroundColor: '#1E2C3A',
  },
  photoSeam: {
    position: 'absolute',
    top: '43%',
    left: '50%',
    marginLeft: -13,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: cream,
    borderWidth: 1.5,
    borderColor: ink,
  },
  photoLabel: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    backgroundColor: 'rgba(23,18,14,0.52)',
    borderRadius: 9,
    paddingVertical: 4,
    paddingHorizontal: 7,
    overflow: 'hidden',
  },
  theirLabel: { left: undefined, right: 10 },
  revealPrompt: { position: 'absolute', left: 18, right: 18, top: '43%', alignItems: 'center' },
  revealPromptText: {
    color: ink,
    backgroundColor: cream,
    borderRadius: 99,
    paddingVertical: 8,
    paddingHorizontal: 12,
    overflow: 'hidden',
    fontSize: 10,
    fontWeight: '900',
  },
  phoneCaptionRow: {
    minHeight: 76,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  phoneCaption: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  phoneSubcaption: { color: '#FFFFFF', fontSize: 9, marginTop: 3 },
  jellyButton: {
    width: 35,
    height: 35,
    borderRadius: 18,
    backgroundColor: coral,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: ink,
  },
  jellyButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.95 }] },
  intro: {
    paddingHorizontal: '7%',
    paddingVertical: 125,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 60,
    backgroundColor: cream,
  },
  introCompact: { paddingHorizontal: 20, paddingVertical: 78, flexDirection: 'column', gap: 34 },
  introTitle: {
    width: '42%',
    color: ink,
    fontSize: 64,
    lineHeight: 63,
    letterSpacing: -4,
    fontWeight: '900',
  },
  introTitleCompact: { width: '100%', fontSize: 46, lineHeight: 46, letterSpacing: -2.7 },
  introCopyWrap: { width: '48%', maxWidth: 650, justifyContent: 'center' },
  introCopy: { color: ink, fontSize: 29, lineHeight: 39, letterSpacing: -1.2, fontWeight: '700' },
  introCopyCompact: { fontSize: 23, lineHeight: 32 },
  introSmall: { color: muted, fontSize: 15, lineHeight: 23, marginTop: 26, maxWidth: 470 },
  steps: {
    flexDirection: 'row',
    backgroundColor: butter,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: rule,
  },
  stepsCompact: { flexDirection: 'column' },
  stepCard: {
    flex: 1,
    minHeight: 350,
    paddingHorizontal: '4%',
    paddingVertical: 48,
    borderRightWidth: 1,
    borderRightColor: rule,
    justifyContent: 'flex-end',
  },
  stepSymbol: { color: ink, fontSize: 46, fontWeight: '900', marginBottom: 'auto' },
  stepTitle: { color: ink, fontSize: 28, lineHeight: 32, fontWeight: '900', letterSpacing: -1.2 },
  stepCopy: { color: muted, fontSize: 15, lineHeight: 23, marginTop: 14, maxWidth: 320 },
  promise: {
    paddingHorizontal: '7%',
    paddingVertical: 120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: '9%',
    backgroundColor: '#FFFFFF',
  },
  promiseCompact: { paddingHorizontal: 20, paddingVertical: 80, flexDirection: 'column', gap: 55 },
  promiseArt: { width: '42%', minHeight: 330, alignItems: 'center', justifyContent: 'center' },
  promiseDisc: {
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: ink,
    borderWidth: 1,
    borderColor: rule,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateX: -50 }, { rotate: '-7deg' }],
  },
  promiseDiscSecond: {
    position: 'absolute',
    backgroundColor: '#55524D',
    transform: [{ translateX: 52 }, { translateY: 70 }, { rotate: '8deg' }],
  },
  promiseDiscText: {
    color: '#FFFFFF',
    fontSize: 91,
    lineHeight: 91,
    fontWeight: '900',
    letterSpacing: -6,
  },
  promiseDiscSmall: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  promiseCopy: { width: '49%', maxWidth: 650 },
  promiseCopyCompact: { width: '100%' },
  promiseTitle: {
    color: ink,
    fontSize: 57,
    lineHeight: 58,
    fontWeight: '900',
    letterSpacing: -3.2,
  },
  promiseTitleCompact: { fontSize: 43, lineHeight: 44, letterSpacing: -2.3 },
  promiseBody: { color: muted, fontSize: 17, lineHeight: 27, maxWidth: 540, marginTop: 25 },
  promiseList: { marginTop: 30, gap: 12 },
  promiseItem: { color: ink, fontSize: 15, fontWeight: '700' },
  textLink: {
    color: ink,
    fontSize: 14,
    fontWeight: '900',
    textDecorationLine: 'underline',
    marginTop: 28,
  },
  finalCta: {
    paddingHorizontal: 20,
    paddingVertical: 125,
    alignItems: 'center',
    backgroundColor: '#EEECE7',
  },
  finalCtaCompact: { paddingVertical: 84 },
  finalLogo: { width: 160, height: 70, marginBottom: 30 },
  finalTitle: {
    color: ink,
    fontSize: 66,
    lineHeight: 68,
    letterSpacing: -4,
    fontWeight: '900',
    textAlign: 'center',
    maxWidth: 850,
  },
  finalTitleCompact: { fontSize: 43, lineHeight: 45, letterSpacing: -2.5 },
  lightButton: {
    color: '#FFFFFF',
    backgroundColor: ink,
    borderRadius: 99,
    paddingVertical: 17,
    paddingHorizontal: 26,
    overflow: 'hidden',
    fontSize: 15,
    fontWeight: '900',
    textDecorationLine: 'none',
    marginTop: 35,
  },
  footer: {
    minHeight: 150,
    backgroundColor: butter,
    borderTopWidth: 1,
    borderTopColor: rule,
    paddingHorizontal: '5%',
    paddingVertical: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 30,
  },
  footerCompact: { flexDirection: 'column', alignItems: 'flex-start', paddingHorizontal: 20 },
  footerTagline: { color: ink, fontSize: 16, fontWeight: '800' },
  footerLinks: { flexDirection: 'row', gap: 24 },
  footerLink: { color: muted, fontSize: 13, fontWeight: '700', textDecorationLine: 'none' },
  copyright: { color: muted, fontSize: 11 },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.canvas,
  },
});
