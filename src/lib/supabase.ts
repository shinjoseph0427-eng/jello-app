import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { secureAuthStorage } from '@/lib/secureAuthStorage';
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const isWebServer = Platform.OS === 'web' && typeof window === 'undefined';
export const isSupabaseConfigured = Boolean(url && key && !key.includes('replace-with'));
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, key!, {
      auth: {
        ...(isWebServer ? {} : { storage: secureAuthStorage }),
        autoRefreshToken: !isWebServer,
        persistSession: !isWebServer,
        detectSessionInUrl: false,
      },
    })
  : null;
if (Platform.OS !== 'web' && supabase) AppState.addEventListener('change', (state) => state === 'active' ? supabase.auth.startAutoRefresh() : supabase.auth.stopAutoRefresh());
