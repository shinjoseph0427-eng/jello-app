import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AmbientBackground } from '@/components/AmbientBackground';
import { createChain } from '@/features/chains/api';
import { chainPrompts, type ChainPrompt } from '@/features/chains/prompts';
import { track } from '@/lib/analytics';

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
      const id = await createChain(
        selected.key,
        title,
        selected.key === 'custom' ? `Record 3 seconds for “${title}”.` : selected.instruction,
        targetCount,
      );
      track('chain_created', { prompt: selected.key });
      router.replace({ pathname: '/(tabs)', params: { chain: id } });
    } catch (error) {
      Alert.alert(
        'Thread not started',
        error instanceof Error ? error.message : 'Check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={styles.screen}>
      <AmbientBackground />
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={() => router.back()}
          style={styles.icon}
        >
          <SymbolView name="xmark" tintColor="#171717" size={18} />
        </Pressable>
        <Text style={styles.headerTitle}>Jello Thread</Text>
        <View style={styles.icon} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          How far can 3 seconds go?
        </Text>
        <Text style={styles.copy}>Record. Pass. Reveal.</Text>
        <View style={styles.prompts}>
          {chainPrompts.map((prompt) => {
            const active = selected.key === prompt.key;
            return (
              <Pressable
                key={prompt.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => setSelected(prompt)}
                style={[styles.prompt, active && styles.promptActive]}
              >
                <View style={styles.promptCopy}>
                  <Text style={styles.promptTitle}>{prompt.title}</Text>
                  <Text style={styles.instruction}>{prompt.instruction}</Text>
                </View>
                <View style={[styles.radio, active && styles.radioActive]}>
                  {active && <View style={styles.radioDot} />}
                </View>
              </Pressable>
            );
          })}
        </View>
        {selected.key === 'custom' && (
          <TextInput
            accessibilityLabel="Custom Thread prompt"
            value={custom}
            onChangeText={(value) => setCustom(value.slice(0, 80))}
            autoFocus
            placeholder="What should everyone record?"
            placeholderTextColor="#77777F"
            style={styles.input}
          />
        )}
        <Text style={styles.lengthTitle}>Thread length</Text>
        <View style={styles.lengthPicker}>
          {([5, 10] as const).map((count) => (
            <Pressable
              key={count}
              accessibilityRole="radio"
              accessibilityState={{ checked: targetCount === count }}
              onPress={() => setTargetCount(count)}
              style={[styles.lengthOption, targetCount === count && styles.lengthSelected]}
            >
              <Text style={styles.lengthCount}>{count} people</Text>
              <Text style={styles.lengthTime}>up to {count * 3} seconds</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          disabled={!title || busy}
          onPress={() => void start()}
          style={[styles.start, (!title || busy) && styles.disabled]}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Text style={styles.startText}>Record your 3 seconds</Text>
              <SymbolView name="camera.fill" tintColor="#FFFFFF" size={18} />
            </>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FAF9F6' },
  header: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: '#171717', fontSize: 17, fontWeight: '700' },
  content: { padding: 24, paddingBottom: 120 },
  title: {
    color: '#171717',
    fontSize: 38,
    lineHeight: 41,
    fontWeight: '900',
    letterSpacing: -1.4,
    maxWidth: 330,
  },
  copy: { color: '#6F6C67', fontSize: 17, lineHeight: 24, marginTop: 12, marginBottom: 28 },
  prompts: { gap: 2 },
  prompt: {
    minHeight: 78,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 18,
  },
  promptActive: { backgroundColor: '#EEECE7' },
  promptCopy: { flex: 1 },
  promptTitle: { color: '#171717', fontSize: 18, fontWeight: '700' },
  instruction: { color: '#6F6C67', fontSize: 14, lineHeight: 19, marginTop: 3 },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#55555D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { borderColor: '#171717' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#171717' },
  input: {
    height: 58,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    color: '#171717',
    fontSize: 17,
    paddingHorizontal: 18,
    marginTop: 18,
  },
  lengthTitle: { color: '#171717', fontSize: 18, fontWeight: '800', marginTop: 28, marginBottom: 12 },
  lengthPicker: { flexDirection: 'row', gap: 10 },
  lengthOption: {
    flex: 1,
    minHeight: 68,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    padding: 13,
  },
  lengthSelected: { borderWidth: 1, borderColor: '#171717', backgroundColor: '#EEECE7' },
  lengthCount: { color: '#171717', fontSize: 16, fontWeight: '800' },
  lengthTime: { color: '#6F6C67', fontSize: 12, marginTop: 3 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 24,
    backgroundColor: '#FAF9F6F2',
  },
  start: {
    height: 56,
    borderRadius: 28,
    backgroundColor: '#171717',
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startText: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  disabled: { opacity: 0.4 },
});
