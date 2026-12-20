import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { blockUser, listFriends, listMoments } from './api';

export function friendsQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['friends', userId],
    queryFn: listFriends,
    enabled: Boolean(userId),
    staleTime: 20_000,
  });
}

export function momentsQuery(userId: string | undefined) {
  return queryOptions({
    queryKey: ['moments', userId],
    queryFn: listMoments,
    enabled: Boolean(userId),
    staleTime: 20_000,
  });
}

export function useBlockUserAndRefreshMoments() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const { queryKey } = momentsQuery(session?.user.id);
  return async (targetId: string) => {
    await blockUser(targetId);
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, (items) => items?.filter(
      (item) => item.initiator_id !== targetId && item.responder_id !== targetId,
    ));
    void queryClient.invalidateQueries({ queryKey });
  };
}
