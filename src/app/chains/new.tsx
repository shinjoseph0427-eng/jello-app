import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { Body, EditorialTitle, Eyebrow, PrimaryButton, Rule, ScreenHeader } from '@/components/thread/ui';
import { createChain } from '@/features/chains/api';
import { chainPrompts, type ChainPrompt } from '@/features/chains/prompts';
import { track } from '@/lib/analytics';
import { colors, space, tertiaryText, type } from '@/theme/tokens';

// Choose a prompt → record → pass. Five people by default.
export default function NewChainScreen() {
  const [selected, setSelected] = useState<ChainPrompt>(chainPrompts[0]!);
  const [custom, setCustom] = useState('');
  const [targetCount, setTargetCount] = useState<5 | 10>(5);
  const [busy, setBusy] = useState(false);
  const title = selected.key === 'custom' ? custom.trim() : selected.title;

  const start = async () => {
    if (!title || busy) return;
    setBusy(true);
    try {
      const id = await createChain(selected.key, title,
        selected.key === 'custom' ? `Record 3 seconds for “${title}”.` : selected.instruction, targetCount);
      track('chain_created', { prompt: selected.key });
      router.replace({ pathname: '/(tabs)', params: { chain: id } });
    } catch (error) {
      Alert.alert('Thread not started', error instanceof Error ? error.message : 'Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <AmbientBackground />
      <ScreenHeader icon="xmark" onBack={() => router.back()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <Eyebrow>New Thread</Eyebrow>
          <EditorialTitle>How far can 3 seconds go?</EditorialTitle>
          <Body muted>Pick a prompt, record your moment, pass it on. Nobody sees the whole thing until it’s finished.</Body>

          <View style={styles.list} accessibilityRole="radiogroup">
            {chainPrompts.map((prompt) => {
              const active = selected.key === prompt.key;
              return (
                <Pressable key={prompt.key} accessibilityRole="radio" accessibilityState={{ checked: active }}
                  accessibilityHint={prompt.instruction} onPress={() => setSelected(prompt)} style={styles.prompt}>
                  <Text style={[styles.promptTitle, !active && styles.promptIdle]}>{prompt.title}</Text>
                  {active && <Text style={styles.promptInstruction}>{prompt.instruction}</Text>}
                </Pressable>
              );
            })}
          </View>
          {selected.key === 'custom' && (
            <TextInput accessibilityLabel="Custom Thread prompt" value={custom} onChangeText={(value) => setCustom(value.slice(0, 80))}
              autoFocus placeholder="What should everyone record?" placeholderTextColor={tertiaryText} style={styles.input}
              returnKeyType="done" />
          )}

          <Rule style={styles.rule} />
          <View style={styles.lengthRow}>
            <Text style={styles.lengthLabel}>People</Text>
            {([5, 10] as const).map((count) => (
              <Pressable key={count} accessibilityRole="radio" accessibilityState={{ checked: targetCount === count }}
                accessibilityLabel={`${count} people, up to ${count * 3} seconds`} onPress={() => setTargetCount(count)}
                hitSlop={8} style={[styles.lengthOption, targetCount === count && styles.lengthActive]}>
                <Text style={[styles.lengthText, targetCount === count && styles.lengthTextActive]}>{count}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton label="Record your 3 seconds" icon="camera" busy={busy} disabled={!title} onPress={() => void start()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingBottom: 40, gap: 10, width: '100%', maxWidth: 520, alignSelf: 'center' },
  list: { marginTop: 22 },
  prompt: { paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  promptTitle: { ...type.title, color: colors.text },
  promptIdle: { color: tertiaryText },
  promptInstruction: { ...type.body, color: colors.secondary, marginTop: 4, maxWidth: 360 },
  input: { ...type.body, minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.text, color: colors.text, marginTop: 4 },
  rule: { marginVertical: 22 },
  lengthRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lengthLabel: { ...type.headline, color: colors.text, flex: 1 },
  lengthOption: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  lengthActive: { backgroundColor: colors.text, borderColor: colors.text },
  lengthText: { ...type.headline, color: colors.text },
  lengthTextActive: { color: '#FFFFFF' },
  footer: { paddingHorizontal: space.lg, paddingTop: 10, paddingBottom: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
});
