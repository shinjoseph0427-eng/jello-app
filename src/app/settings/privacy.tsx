import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '@/constants/legal';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { TranslucentCard } from '@/components/TranslucentCard';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  allowModerationConsent,
  hasModerationConsent,
  moderationEnabled,
  revokeModerationConsent,
} from '@/features/jello/moderationConsent';
import { getRewindExportConsent, setRewindExportConsent } from '@/features/clips/api';
import { colors, radius, space } from '@/theme/tokens';

export default function PrivacyScreen() {
  const ownerId = useAuth().session?.user.id;
  return (
    <Screen>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()}><Text style={styles.back}>‹</Text></Pressable>
        <Text style={styles.headerTitle}>Privacy and safety</Text>
        <View style={styles.spacer} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Private Moments</Text>
        <Text style={styles.copy}>Only the people in a Together moment can see it. Group clips are visible only to members of that group. Nothing you share is public.</Text>
        <TranslucentCard style={styles.card}>
          <Text style={styles.cardTitle}>Contacts</Text>
          <Text style={styles.cardCopy}>Contact names and phone numbers stay on your device and are only used to help you choose who to invite.</Text>
        </TranslucentCard>
        <TranslucentCard style={styles.card}>
          <Text style={styles.cardTitle}>Blocking</Text>
          <Text style={styles.cardCopy}>Blocking removes the friendship, cancels pending requests and moments, and prevents future discovery or invitations.</Text>
        </TranslucentCard>
        {moderationEnabled && ownerId ? <ModerationPreference key={ownerId} ownerId={ownerId} /> : null}
        {ownerId ? <RewindExportPreference key={`rewind-${ownerId}`} /> : null}
        <Pressable onPress={() => router.push('/settings/blocked')} style={styles.row}>
          <Text style={styles.rowText}>Blocked people</Text><Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable onPress={() => router.push(PRIVACY_POLICY_URL)} style={styles.row}>
          <Text style={styles.rowText}>Privacy policy</Text><Text style={styles.chevron}>›</Text>
        </Pressable>
        <Pressable onPress={() => router.push(TERMS_OF_SERVICE_URL)} style={styles.row}>
          <Text style={styles.rowText}>Terms of service</Text><Text style={styles.chevron}>›</Text>
        </Pressable>
        <Text style={styles.support}>Safety contact: jelloapp.support@gmail.com</Text>
      </ScrollView>
    </Screen>
  );
}

function ModerationPreference({ ownerId }: { ownerId: string }) {
  const cache = useQueryClient();
  const queryKey = ['moderation-consent', ownerId];
  const preference = useQuery({ queryKey, queryFn: () => hasModerationConsent(ownerId) });
  const change = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) return allowModerationConsent(ownerId);
      await revokeModerationConsent(ownerId);
      return false;
    },
    onSuccess: (allowed) => cache.setQueryData(queryKey, allowed),
    onError: () => Alert.alert('Could not save preference', 'Check your connection and try again.'),
  });

  return (
    <View style={styles.row}>
      <Text style={styles.rowText}>Allow safety checks</Text>
      {preference.isError ? (
        <Pressable accessibilityRole="button" onPress={() => void preference.refetch()}>
          <Text style={styles.cardCopy}>Retry</Text>
        </Pressable>
      ) : (
        <Switch accessibilityLabel="Allow safety checks with OpenAI" value={preference.data === true}
          disabled={preference.isPending || change.isPending} onValueChange={(next) => change.mutate(next)} />
      )}
    </View>
  );
}
function RewindExportPreference() {
  const cache = useQueryClient();
  const queryKey = ['rewind-export-consent'];
  const preference = useQuery({ queryKey, queryFn: getRewindExportConsent });
  const change = useMutation({
    mutationFn: async (next: boolean) => { await setRewindExportConsent(next); return next; },
    onSuccess: (allowed) => cache.setQueryData(queryKey, allowed),
    onError: () => Alert.alert('Could not save preference', 'Check your connection and try again.'),
  });
  return (
    <>
      <View style={styles.row}>
        <Text style={styles.rowText}>Include my clips in saved Rewinds</Text>
        <Switch accessibilityLabel="Include my clips when friends save or share a Rewind" value={preference.data !== false}
          disabled={preference.isPending || change.isPending} onValueChange={(next) => change.mutate(next)} />
      </View>
      <Text style={[styles.cardCopy, styles.rowHint]}>When this is off, your clips still play in Rewinds inside jello, but they’re left out when a friend saves or shares one.</Text>
    </>
  );
}
const styles = StyleSheet.create({ rowHint: { paddingHorizontal: 6 }, header: { height: 62, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, back: { color: colors.text, fontSize: 40, fontWeight: '300' }, headerTitle: { color: colors.text, fontSize: 18, fontWeight: '700' }, spacer: { width: 24 }, content: { padding: space.lg, paddingBottom: 80 }, title: { color: colors.text, fontSize: 30, fontWeight: '800' }, copy: { color: colors.secondary, fontSize: 16, lineHeight: 23, marginTop: 9, marginBottom: 22 }, card: { borderRadius: radius.lg, backgroundColor: colors.surface, padding: 19, marginBottom: 12 }, cardTitle: { color: colors.text, fontSize: 18, fontWeight: '700' }, cardCopy: { color: colors.secondary, fontSize: 14, lineHeight: 20, marginTop: 6 }, row: { minHeight: 58, borderRadius: radius.md, backgroundColor: colors.raised, marginTop: 10, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center' }, rowText: { color: colors.text, fontSize: 16, flex: 1, fontWeight: '600' }, chevron: { color: colors.secondary, fontSize: 28 }, support: { color: colors.secondary, textAlign: 'center', fontSize: 13, marginTop: 30 } });
