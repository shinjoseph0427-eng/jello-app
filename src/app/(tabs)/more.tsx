import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { FloatingProfileCircle } from '@/components/MainTabHeader';
import { colors, radius, space } from '@/theme/tokens';

const actions = [
  { label: 'new group', detail: 'Start a private group with your people', icon: 'person.3', route: '/chains/new' },
  { label: 'friends', detail: 'Find friends and manage requests', icon: 'person.2', route: '/friends' },
  { label: 'settings', detail: 'Profile, privacy, and notifications', icon: 'gearshape', route: '/profile' },
] as const;

export default function MoreScreen() {
  return <Screen>
    <FloatingProfileCircle />
    <View style={styles.content}>
      <Text accessibilityRole="header" style={styles.wordmark}>JELLO</Text>
      <Text style={styles.title}>More</Text>
      <View style={styles.menu}>
        {actions.map((action, index) => <Pressable key={action.label} accessibilityRole="button"
          onPress={() => router.push(action.route)} style={({ pressed }) => [styles.row, index > 0 && styles.divider, pressed && styles.pressed]}>
          <View style={styles.icon}><SymbolView name={action.icon} size={21} tintColor={colors.text} /></View>
          <View style={styles.copy}><Text style={styles.label}>{action.label}</Text><Text style={styles.detail}>{action.detail}</Text></View>
          <SymbolView name="chevron.right" size={17} tintColor={colors.secondary} />
        </Pressable>)}
      </View>
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingTop: 22, paddingHorizontal: space.lg },
  wordmark: { color: '#FFFFFF', fontSize: 31, lineHeight: 35, fontWeight: '900', letterSpacing: -2 },
  title: { color: colors.text, fontSize: 15, marginTop: 5, marginBottom: 28 },
  menu: { borderRadius: radius.lg, backgroundColor: '#17171970', paddingHorizontal: space.md, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF24' },
  row: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 13 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#FFFFFF1A' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF1F' },
  copy: { flex: 1 }, label: { color: colors.text, fontSize: 18, fontWeight: '600' },
  detail: { color: colors.text, fontSize: 13, lineHeight: 18, marginTop: 3 }, pressed: { opacity: 0.62 },
});
