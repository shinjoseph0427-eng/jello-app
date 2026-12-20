import { Redirect, useLocalSearchParams } from 'expo-router';
import { MomentsJournal } from './(tabs)/moments';
import { useAuth } from '@/features/auth/AuthProvider';

export default function SharedMemories() {
  const { friendId, name } = useLocalSearchParams<{ friendId?: string; name?: string }>();
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <Redirect href="/auth/welcome" />;
  if (!friendId) return <Redirect href="/moments" />;
  return <MomentsJournal friendId={friendId} friendName={name} />;
}
