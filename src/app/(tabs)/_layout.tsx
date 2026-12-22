import { Redirect, Tabs, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCapsule } from '@/components/GlassCapsule';
import { NativeGlassGroup } from '@/components/NativeGlassGroup';
import { useAuth } from '@/features/auth/AuthProvider';

// Selected tabs keep the glass, tinted to ink so they read clearly against unselected ones.
const ACTIVE_GLASS = '#171717E0';

export default function TabLayout() {
  const { session, loading, profile, profileLoading } = useAuth();
  const { bottom } = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);
  const pendingMenuRoute = useRef<'/chains/new' | '/friends' | '/profile' | null>(null);
  const reduceMotion = useReducedMotion();

  const openPendingMenuRoute = () => {
    const route = pendingMenuRoute.current;
    if (!route) return;
    pendingMenuRoute.current = null;
    router.navigate(route);
  };

  if (loading || profileLoading) return <View style={styles.loading}><ActivityIndicator color="#FFFFFF" /></View>;
  if (!session) return <Redirect href="/auth/welcome" />;
  if (!profile?.username_completed) return <Redirect href="/onboarding/profile" />;

  return <>
    <Tabs screenOptions={{ headerShown: false, animation: reduceMotion ? 'none' : 'fade', sceneStyle: { backgroundColor: '#000' } }}
      tabBar={({ state, navigation }) => {
        const active = state.routes[state.index]?.name;
        if (active === 'friends' || active === 'more') return null;
        const selectTab = (name: 'index' | 'moments' | 'notifications') => {
          const route = state.routes.find((item) => item.name === name);
          if (!route) return;
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!event.defaultPrevented && active !== name) navigation.navigate(name);
        };
        return <View style={[styles.dock, active === 'index' && styles.cameraDock, { paddingBottom: Math.max(bottom, 12) }]}>
          <NativeGlassGroup spacing={10}>
          <View style={styles.controls}>
            <Pressable accessibilityRole="tab" accessibilityLabel="Notifications"
              accessibilityState={{ selected: active === 'notifications' }}
              onPress={() => selectTab('notifications')} style={styles.circle}>
              <GlassCapsule interactive tintColor={active === 'notifications' ? ACTIVE_GLASS : undefined} />
              <SymbolView name={active === 'notifications' ? 'bell.fill' : 'bell'} size={22} tintColor="#FFFFFF" fallback={<Text style={styles.label}>{'\u{1F514}\uFE0E'}</Text>} />
            </Pressable>
            <View style={styles.pill}>
              <GlassCapsule />
              {(['index', 'moments'] as const).map((name) => (
                <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: active === name }}
                  onPress={() => selectTab(name)} style={styles.segment}>
                  {active === name && <GlassCapsule interactive tintColor={ACTIVE_GLASS} />}
                  <Text style={[styles.label, active === name && styles.activeLabel]}>{name === 'index' ? 'camera' : 'thread'}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="More"
              accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(true)} style={styles.circle}>
              <GlassCapsule interactive />
              <Text style={styles.icon}>+</Text>
            </Pressable>
          </View>
          </NativeGlassGroup>
        </View>;
      }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="moments" />
      <Tabs.Screen name="notifications" />
      <Tabs.Screen name="friends" options={{ href: null }} />
      <Tabs.Screen name="more" options={{ href: null }} />
    </Tabs>
    <Modal transparent visible={menuOpen} animationType={reduceMotion ? 'none' : 'fade'}
      onDismiss={openPendingMenuRoute} onRequestClose={() => setMenuOpen(false)}>
      <View style={[styles.menuLayout, { paddingBottom: Math.max(bottom, 12) + 64 }]} accessibilityViewIsModal>
        <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={StyleSheet.absoluteFill}
          onPress={() => setMenuOpen(false)} />
        <View style={styles.menu}>
          <GlassCapsule radius={24} />
          {([{ label: 'new group', route: '/chains/new' }, { label: 'friends', route: '/friends' }, { label: 'settings', route: '/profile' }] as const).map(({ label, route }) => (
            <Pressable key={route} accessibilityRole="button" style={styles.menuAction} onPress={() => {
              if (pendingMenuRoute.current) return;
              pendingMenuRoute.current = route;
              setMenuOpen(false);
              if (Platform.OS !== 'ios') requestAnimationFrame(openPendingMenuRoute);
            }}>
              <Text style={styles.menuLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4F5149' },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20, backgroundColor: 'transparent', paddingTop: 8, paddingHorizontal: 18 },
  cameraDock: { backgroundColor: 'transparent' },
  controls: { width: '100%', maxWidth: 400, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  circle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  pill: { flex: 1, maxWidth: 204, minHeight: 48, flexDirection: 'row', padding: 4, borderRadius: 999 },
  segment: { flex: 1, minHeight: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  label: { color: '#FFFFFFD9', fontSize: 15, fontWeight: '600' },
  activeLabel: { color: '#FFFFFF', fontWeight: '700' },
  icon: { color: '#FFFFFF', fontSize: 29, lineHeight: 34 },
  menuLayout: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', paddingHorizontal: 18 },
  menu: { width: 188, borderRadius: 24, overflow: 'hidden', borderColor: '#FFFFFF40', borderWidth: StyleSheet.hairlineWidth, padding: 8 },
  menuLabel: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  menuAction: { minHeight: 48, paddingHorizontal: 14, justifyContent: 'center' },
});
