import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { SupportedStorage } from '@supabase/supabase-js';

const CHUNK_SIZE = 1800;

function secureKey(key: string) {
  return `jello.auth.${key.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

async function chunkCount(key: string) {
  const value = await SecureStore.getItemAsync(`${secureKey(key)}.chunks`);
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 && count < 128 ? count : 0;
}

async function removeSecureValue(key: string) {
  const prefix = secureKey(key);
  const count = await chunkCount(key);
  await Promise.all([
    ...Array.from({ length: count }, (_, index) => SecureStore.deleteItemAsync(`${prefix}.${index}`)),
    SecureStore.deleteItemAsync(`${prefix}.chunks`),
  ]);
}

/** Stores Supabase sessions in Keychain/Keystore and migrates existing AsyncStorage sessions once. */
export const secureAuthStorage: SupportedStorage = {
  async getItem(key) {
    const prefix = secureKey(key);
    const count = await chunkCount(key);
    if (count) {
      const chunks = await Promise.all(Array.from({ length: count }, (_, index) => SecureStore.getItemAsync(`${prefix}.${index}`)));
      if (chunks.every((chunk): chunk is string => chunk !== null)) return chunks.join('');
      await removeSecureValue(key);
    }

    const legacy = await AsyncStorage.getItem(key);
    if (!legacy) return null;
    await this.setItem(key, legacy);
    await AsyncStorage.removeItem(key);
    return legacy;
  },

  async setItem(key, value) {
    await removeSecureValue(key);
    const prefix = secureKey(key);
    const chunks = Array.from({ length: Math.ceil(value.length / CHUNK_SIZE) }, (_, index) => value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE));
    await Promise.all(chunks.map((chunk, index) => SecureStore.setItemAsync(`${prefix}.${index}`, chunk)));
    await SecureStore.setItemAsync(`${prefix}.chunks`, String(chunks.length));
    await AsyncStorage.removeItem(key);
  },

  async removeItem(key) {
    await Promise.all([removeSecureValue(key), AsyncStorage.removeItem(key)]);
  },
};
