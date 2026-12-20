import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { friendsQuery, momentsQuery, useBlockUserAndRefreshMoments } from '@/features/jello/momentsQuery';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Screen } from '@/components/Screen';
import { FloatingProfileCircle, tabActionSize } from '@/components/MainTabHeader';
import { MomentComposition } from '@/components/MomentComposition';
import { AddYourSideButton } from '@/components/AddYourSideButton';
import { isFullScreenPhoto } from '@/features/jello/momentKinds';
import { FindFriendsNote } from '@/components/FindFriendsNote';
import { NoMomentsCompleted, NoMomentsYet, SendFirstMoment } from '@/components/NoMomentsYet';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  deleteMomentFromAlbum,
  reportMoment,
  type Moment,
} from '@/features/jello/api';
import { colors, radius, space } from '@/theme/tokens';
import { GroupMoments } from '@/components/GroupMoments';
import { TogetherStrip } from '@/components/TogetherStrip';
import { groupsQuery } from '@/features/groups/queries';
import { listMyChains } from '@/features/chains/api';

const dateGroups = ['Years', 'Months', 'Weeks'] as const;
type DateGroup = (typeof dateGroups)[number];
type GalleryRow =
  | { kind: 'moment'; key: string; moment: Moment }
  | { kind: 'heading'; key: string; title: string }
  | { kind: 'grid'; key: string; moments: Moment[]; columns: number };

function yearColumns(photoCount: number) {
  if (photoCount >= 80) return 12;
  if (photoCount >= 48) return 10;
  if (photoCount >= 24) return 8;
  if (photoCount >= 12) return 6;
  return 4;
}

function groupMoments(moments: Moment[], period: DateGroup, defaultColumns: number): GalleryRow[] {
  const groups = new Map<string, { title: string; moments: Moment[] }>();
  const timestamp = (moment: Moment) => Date.parse(moment.completed_at ?? moment.created_at);
  for (const moment of [...moments].sort((a, b) => timestamp(b) - timestamp(a))) {
    const date = new Date(timestamp(moment));
    let title = 'Unknown date';
    let key = 'undated';
    if (Number.isFinite(date.getTime())) {
      if (period === 'Weeks') date.setDate(date.getDate() - (date.getDay() + 6) % 7);
      const year = date.getFullYear();
      const month = date.getMonth();
      key = period === 'Years' ? String(year) : period === 'Months' ? `${year}-${month}` : date.toDateString();
      title = period === 'Years' ? String(year) : period === 'Months'
        ? date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
        : `Week of ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    const group = groups.get(key) ?? { title, moments: [] };
    group.moments.push(moment);
    groups.set(key, group);
  }

  return Array.from(groups, ([key, group]): GalleryRow[] => {
    const columns = period === 'Years' ? yearColumns(group.moments.length) : defaultColumns;
    const rows: GalleryRow[] = [{ kind: 'heading', key: `heading:${key}`, title: group.title }];
    for (let index = 0; index < group.moments.length; index += columns) {
      const moments = group.moments.slice(index, index + columns);
      rows.push({ kind: 'grid', key: `grid:${moments[0]?.id}`, moments, columns });
    }
    return rows;
  }).flat();
}

export default function MomentsScreen() {
  const { momentId, group } = useLocalSearchParams<{ momentId?: string; group?: string }>();
  return <MomentsJournal momentId={momentId} groupId={group} />;
}

export function MomentsJournal({ friendId, friendName, momentId, groupId: groupParam }: {
  friendId?: string; friendName?: string; momentId?: string; groupId?: string;
}) {
  const { session } = useAuth();
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const ink = '#171717';
  const muted = '#6F6C67';
  const tile = '#EEECE7';
  const photoWidth = Math.min(width - space.md * 2, 420);
  const userId = session?.user.id;
  const blockUser = useBlockUserAndRefreshMoments();
  const queryClient = useQueryClient();
  const { data: moments = [], isLoading, isError, refetch } = useQuery(momentsQuery(userId));
  const { data: friends } = useQuery(friendsQuery(userId));
  const hasFriends = Boolean(friends?.length);
  const { data: groups = [] } = useQuery({ ...groupsQuery(userId), enabled: Boolean(userId) && !friendId });
  const { data: chains = [] } = useQuery({ queryKey: ['chains', userId], queryFn: listMyChains, enabled: Boolean(userId) && !friendId });
  // The selected space: Together (legacy Two Sides) history (null) or one group. A new ?group= link selects that group.
  const [groupChoice, setGroupChoice] = useState({ param: groupParam, id: groupParam ?? null });
  let selectedGroupId = groupChoice.id;
  if (groupChoice.param !== groupParam) {
    selectedGroupId = groupParam ?? null;
    setGroupChoice({ param: groupParam, id: selectedGroupId });
  }
  const selectedGroup = friendId ? undefined : groups.find((item) => item.id === selectedGroupId);
  const selectSpace = (id: string | null) => setGroupChoice((current) => ({ ...current, id }));
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [activeMomentId, setActiveMomentId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [deletingMomentId, setDeletingMomentId] = useState<string | null>(null);
  const [gridOpen, setGridOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const listOpacity = useSharedValue(1);
  const listFadeStyle = useAnimatedStyle(() => ({ opacity: listOpacity.get() }));
  const [momentFilter, setMomentFilter] = useState<'all' | 'waiting' | 'completed'>('all');
  const [dateGroup, setDateGroup] = useState<DateGroup>('Months');
  const hideControlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    },
    [],
  );
  useFocusEffect(useCallback(() => {
    if (!userId) return;
    void queryClient.fetchQuery(momentsQuery(userId)).catch(() => undefined);
    void queryClient.fetchQuery(friendsQuery(userId)).catch(() => undefined);
    void queryClient.invalidateQueries({ queryKey: groupsQuery(userId).queryKey });
  }, [queryClient, userId]));

  const safetyOptions = (moment: Moment) =>
    Alert.alert(moment.other_display_name, 'Safety options', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        onPress: () =>
          void reportMoment(moment.id, 'other')
            .then(() =>
              Alert.alert('Report received', 'You can also block this person immediately.'),
            )
            .catch((error) =>
              Alert.alert('Report not sent', error instanceof Error ? error.message : 'Try again.'),
            ),
      },
      {
        text: 'Block',
        style: 'destructive',
        onPress: () => {
          const targetId =
            moment.initiator_id === session?.user.id ? moment.responder_id : moment.initiator_id;
          void blockUser(targetId)
            .catch((error) =>
              Alert.alert('Could not block', error instanceof Error ? error.message : 'Try again.'),
            );
        },
      },
    ]);

  const revealControls = (momentId: string) => {
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    setActiveMomentId(momentId);
    hideControlsTimer.current = setTimeout(
      () => setActiveMomentId((current) => (current === momentId ? null : current)),
      3000,
    );
  };
  const hideControls = () => {
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = null;
    setActiveMomentId(null);
  };

  const openFriendChat = (moment: Moment) => {
    const otherId = moment.initiator_id === userId ? moment.responder_id : moment.initiator_id;
    hideControls();
    // Already inside this friend's shared memories (opened from their chat): go back instead of stacking another chat.
    if (friendId && friendId === otherId && router.canGoBack()) {
      router.back();
      return;
    }
    router.push({
      pathname: '/chat/[id]',
      params: { id: otherId, name: moment.other_display_name, avatarPath: moment.other_avatar_path ?? '' },
    });
  };
  const confirmDelete = (moment: Moment) => {
    if (!userId || deletingMomentId) return;
    Alert.alert('Delete from your Thread?', 'This removes the photo from your album. Your friend can still see it in theirs.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete from my album',
        style: 'destructive',
        onPress: () => {
          setDeletingMomentId(moment.id);
          const { queryKey } = momentsQuery(userId);
          void deleteMomentFromAlbum(moment.id).then(async () => {
            await queryClient.cancelQueries({ queryKey });
            queryClient.setQueryData(queryKey, (items) => items?.filter((item) => item.id !== moment.id));
            setViewerId((current) => current === moment.id ? null : current);
            hideControls();
            void queryClient.invalidateQueries({ queryKey });
          }).catch(() => Alert.alert('Could not delete Moment', 'Please try again.'))
            .finally(() => setDeletingMomentId(null));
        },
      },
    ]);
  };

  const shareMoment = async (moment: Moment) => {
    try {
      await Share.share({
        title: 'Jello Thread',
        message: `A moment together with ${moment.other_display_name} on jello.`,
      });
    } catch (error) {
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Try again.');
    }
  };

  const isIncoming = (moment: Moment) =>
    moment.layout !== 'full' && moment.status === 'waiting_for_friend' && moment.responder_id === session?.user.id;
  const visibleMoments = moments.filter((moment) =>
    (moment.side_one_url || moment.side_two_url)
      && (!friendId || moment.initiator_id === friendId || moment.responder_id === friendId),
  ).sort((a, b) =>
    (friendId ? 0 : Number(isIncoming(b)) - Number(isIncoming(a))) ||
    Date.parse(b.completed_at ?? b.created_at) - Date.parse(a.completed_at ?? a.created_at),
  );
  const viewedMoment = visibleMoments.find((moment) => moment.id === viewerId);
  const targetExists = visibleMoments.some((moment) => moment.id === momentId);
  const focusedTarget = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focused) { focusedTarget.current = undefined; return; }
    if (!momentId || !targetExists || focusedTarget.current === momentId) return;
    const frame = requestAnimationFrame(() => {
      setViewerId(momentId);
      focusedTarget.current = momentId;
    });
    return () => cancelAnimationFrame(frame);
  }, [focused, momentId, targetExists]);

  const columns = width >= 620 ? 4 : 3;
  const gridWidth = Math.min(width - 24, 800);
  const yearOverview = gridOpen && dateGroup === 'Years';
  const waitingMoments = visibleMoments.filter((moment) => moment.layout !== 'full' && moment.status === 'waiting_for_friend');
  const activeFilter = gridOpen ? 'all' : momentFilter;
  const displayedMoments = activeFilter === 'waiting' ? waitingMoments
    : activeFilter === 'completed' ? visibleMoments.filter((moment) => moment.status === 'completed' || isFullScreenPhoto(moment))
    : visibleMoments;
  const rows: GalleryRow[] = gridOpen
    ? groupMoments(displayedMoments, dateGroup, columns)
    : displayedMoments.map((moment) => ({ kind: 'moment', key: moment.id, moment }));

  const pills = gridOpen
    ? dateGroups.map((period) => ({ label: period, selected: period === dateGroup, onPress: () => setDateGroup(period) }))
    : ([
        { value: 'all', label: 'All' },
        { value: 'waiting', label: `${waitingMoments.length} waiting` },
        { value: 'completed', label: 'Completed' },
      ] as const).map(({ value, label }) => ({ label, selected: value === momentFilter, onPress: () => setMomentFilter(value) }));

  return (
    <Screen>
      {focused && <StatusBar style="dark" />}
      <View style={styles.header}>
        <View style={styles.journalHeader}>
          {friendId && <Pressable accessibilityRole="button" accessibilityLabel="Back to chat" onPress={() => router.back()} style={styles.replyLink}>
            <SymbolView name="chevron.left" tintColor={ink} size={18} />
          </Pressable>}
          {!friendId && (
            <Pressable accessibilityRole="button" accessibilityLabel="Open camera" onPress={() => router.navigate('/(tabs)')}>
              <Text style={styles.wordmark}>jello.</Text>
            </Pressable>
          )}
          {friendId && <Text accessibilityRole="header" style={[styles.editorialTitle, { color: ink }]}>Shared memories</Text>}
          {friendId && friendName && <Text style={{ color: muted }}>{friendName}</Text>}
        </View>
        {!friendId && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.spaces}>
            <Pressable accessibilityRole="button" accessibilityLabel="Start a Jello Thread" onPress={() => router.push('/chains/new')}
              style={[styles.spaceChip, styles.chainSpace]}>
              <SymbolView name="link" tintColor="#171717" size={14} />
              <Text style={styles.spaceLabel}>Start a Thread</Text>
            </Pressable>
            {[{ id: null, name: 'Together' }, ...groups].map((item) => {
              const selected = (selectedGroup?.id ?? null) === item.id;
              return (
                <Pressable key={item.id ?? 'two-sides'} accessibilityRole="tab" accessibilityState={{ selected }}
                  onPress={() => { hideControls(); selectSpace(item.id); }}
                  style={[styles.spaceChip, selected && styles.spaceChipSelected]}>
                  <Text numberOfLines={1} style={[styles.spaceLabel, selected && styles.spaceLabelSelected]}>{item.name}</Text>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" accessibilityLabel="Create a group" onPress={() => router.push('/groups/new')}
              style={[styles.spaceChip, styles.newSpace]}>
              <SymbolView name="plus" tintColor="#171717" size={14} />
              <Text style={styles.spaceLabel}>{groups.length ? 'New' : 'New group'}</Text>
            </Pressable>
          </ScrollView>
        )}
        {!friendId && chains.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chainList}>
            {chains.map((chain) => <Pressable key={chain.id} accessibilityRole="button" accessibilityLabel={`Open Thread ${chain.title}`}
              onPress={() => router.push({ pathname: '/chains/[id]', params: { id: chain.id } })} style={styles.chainItem}>
              <View style={[styles.chainState, chain.current_participant_id === userId && styles.chainStateLive]} />
              <Text numberOfLines={1} style={styles.chainTitle}>{chain.title}</Text>
              <Text style={styles.chainCount}>{chain.contribution_count}</Text>
            </Pressable>)}
          </ScrollView>
        )}
        {!selectedGroup && (!friendId || gridOpen) && (
          <View style={styles.dateGroups}>
            {pills.map(({ label, selected, onPress }, index) => (
              <View key={index} style={index === 1 ? undefined : [styles.groupEdge, index === 0 ? styles.groupLeft : styles.groupRight]}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={onPress} style={[styles.dateGroup, selected && styles.selectedDateGroup]}>
                  <Text style={styles.dateGroupLabel}>{label}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </View>
      {selectedGroup ? <GroupMoments key={selectedGroup.id} group={selectedGroup} userId={userId} /> : (
      <Animated.View style={[styles.listPane, listFadeStyle]}>
      <FlatList
        key={gridOpen ? 'grid' : 'journal'}
        data={rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={styles.content}
        ListHeaderComponent={friendId || gridOpen ? null : <TogetherStrip userId={userId} />}
        ItemSeparatorComponent={() => <View style={yearOverview ? styles.yearGridSpacing : gridOpen ? styles.gridSpacing : styles.spacing} />}
        onScrollBeginDrag={hideControls}
        refreshControl={<RefreshControl refreshing={pullRefreshing} tintColor={ink}
          onRefresh={() => {
            setPullRefreshing(true);
            void refetch({ cancelRefetch: false }).finally(() => setPullRefreshing(false));
          }} />}
        ListEmptyComponent={isLoading ? <ActivityIndicator color={muted} /> : isError ?
          <Pressable accessibilityRole="button" onPress={() => void refetch()} style={styles.replyLink}>
            <Text style={[styles.emptyNote, { color: ink }]}>Could not load Thread. Tap to retry.</Text>
          </Pressable> :
          activeFilter === 'waiting' ? (
            <NoMomentsYet />
          ) : activeFilter === 'completed' ? (
            <NoMomentsCompleted />
          ) : friendId || hasFriends ? (
            <SendFirstMoment />
          ) : (
            <View style={styles.emptyJournal}>
              <Text accessibilityRole="header" style={[styles.emptyTitle, { color: ink }]}>Still looking for friends?</Text>
              <Text style={[styles.emptyCaption, { color: muted }]}>Send a friend a 3-second clip to make your first moment together.</Text>
              <FindFriendsNote artwork onPress={() => router.push('/friend-discovery')} />
            </View>
          )}
        renderItem={({ item }) => {
          if (item.kind === 'heading') return (
            <Text accessibilityRole="header" style={[styles.gridHeading, yearOverview && styles.yearHeading, { width: gridWidth, color: ink }]}>{item.title}</Text>
          );
          if (item.kind === 'grid') {
            const gap = yearOverview ? 2 : 4;
            const cellWidth = (gridWidth - (item.columns - 1) * gap) / item.columns;
            return (
            <View style={[styles.gridRow, { width: gridWidth, gap }]}>
              {item.moments.map((moment) => (
                <Pressable
                  key={moment.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Open Moment with ${moment.other_display_name}`}
                  onPress={() => setViewerId(moment.id)}
                  onLongPress={() => safetyOptions(moment)}
                  style={[yearOverview ? styles.yearPhoto : styles.gridPhoto, { width: cellWidth, height: cellWidth }]}
                >
                  <MomentComposition reserveSecond={moment.layout !== 'full' && Boolean(moment.side_one_url)}
                    first={{ uri: moment.side_one_url, path: moment.side_one_path }}
                    second={{ uri: moment.side_two_url, path: moment.side_two_path }} layout={moment.layout} />
                </Pressable>
              ))}
            </View>
            );
          }
          const { moment } = item;
          const canReply =
            isIncoming(moment);
          const status =
            moment.status === 'completed'
              ? 'Moment complete'
              : isFullScreenPhoto(moment)
                ? 'Full-screen photo'
                : canReply
                ? 'Your turn'
                : `Waiting for ${moment.other_display_name}`;
          const controlsVisible = activeMomentId === moment.id;
          return (
            <View style={{ width: photoWidth, alignSelf: 'center' }}>
              <View style={styles.friendByline}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open chat with ${moment.other_display_name}`}
                  hitSlop={8}
                  onPress={() => openFriendChat(moment)}
                  style={styles.bylineFriend}
                >
                  {moment.other_avatar_url
                    ? <Image source={moment.other_avatar_url} style={styles.bylineAvatar} />
                    : <View style={[styles.bylineAvatar, { backgroundColor: tile }]}><Text style={{ color: ink, fontSize: 11 }}>{moment.other_display_name[0]?.toUpperCase()}</Text></View>}
                  <Text numberOfLines={1} style={[styles.bylineName, { color: ink }]}>{moment.other_display_name}</Text>
                </Pressable>
                <Text style={[styles.bylineDate, { color: muted }]}>{new Date(moment.completed_at ?? moment.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${moment.other_display_name}. ${status}. Tap for actions.`}
                onPress={() => moment.status === 'completed' ? revealControls(moment.id) : setViewerId(moment.id)}
                onLongPress={() => safetyOptions(moment)}
                style={styles.momentFrame}
              >
                <MomentComposition
                  reserveSecond={moment.layout !== 'full' && Boolean(moment.side_one_url)}
                  first={{ uri: moment.side_one_url, path: moment.side_one_path }}
                  second={{ uri: moment.side_two_url, path: moment.side_two_path }}
                  layout={moment.layout}
                />
                {controlsVisible && moment.status === 'completed' ? (
                  <Animated.View
                    entering={FadeIn.duration(160)}
                    exiting={FadeOut.duration(180)}
                    style={styles.meta}
                  >
                    <View style={styles.metaCopy}>
                      <Text style={styles.name}>{moment.other_display_name}</Text>
                      <Text style={styles.time}>{status}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel="View full screen"
                      onPress={() => setViewerId(moment.id)} style={styles.actionButton}>
                      <SymbolView name="arrow.up.left.and.arrow.down.right" tintColor={colors.text} size={15} />
                    </Pressable>
                    {moment.status === 'completed' ? (
                      <>
                        <Pressable
                          accessibilityLabel="Share moment"
                          onPress={() => void shareMoment(moment)}
                          style={styles.actionButton}
                        >
                          <SymbolView
                            name="square.and.arrow.up"
                            tintColor={colors.text}
                            size={16}
                          />
                        </Pressable>
                      </>
                    ) : null}
                  </Animated.View>
                ) : null}
              </Pressable>
              {moment.status !== 'completed' && <View style={styles.pendingRow}>
                <Text style={[styles.bylineDate, { color: muted }]}>{status}</Text>
                {canReply && <AddYourSideButton
                  onPress={() => router.push({ pathname: '/reply/[id]', params: {
                    id: moment.id,
                  } })} />}
              </View>}
            </View>
          );
        }}
        />
      </Animated.View>
      )}
      <FloatingProfileCircle leading={!selectedGroup && visibleMoments.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gridOpen ? 'Show one photo at a time' : 'Open photo grid and date sorting'}
          accessibilityState={{ expanded: gridOpen }}
          onPress={() => {
            hideControls();
            if (!reduceMotion) listOpacity.set(0.35);
            setGridOpen((open) => !open);
            if (!reduceMotion) listOpacity.set(withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
          }}
          style={styles.sortButton}
        >
          <SymbolView name={gridOpen ? 'list.bullet' : 'square.grid.3x3'} tintColor={ink} size={21} />
        </Pressable>
      ) : undefined} />
      {viewedMoment && <Modal animationType={reduceMotion ? 'none' : 'fade'} presentationStyle="fullScreen" onRequestClose={() => setViewerId(null)}>
        <SafeAreaProvider>
        <Screen>
          <View style={styles.viewerHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close moment" style={styles.replyLink} onPress={() => setViewerId(null)}>
              <SymbolView name="xmark" tintColor={ink} size={18} />
            </Pressable>
            <Text style={[styles.bylineName, { color: ink }]}>{viewedMoment.other_display_name}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Delete from my Thread"
              disabled={Boolean(deletingMomentId)}
              onPress={() => confirmDelete(viewedMoment)} style={styles.replyLink}>
              {deletingMomentId === viewedMoment.id ? <ActivityIndicator color={ink} /> : <SymbolView name="trash" tintColor={ink} size={19} />}
            </Pressable>
            {viewedMoment.status === 'completed' && <Pressable
              accessibilityRole="button" accessibilityLabel="Share moment"
              onPress={() => void shareMoment(viewedMoment)} style={styles.replyLink}
            >
              <SymbolView name="square.and.arrow.up" tintColor={ink} size={19} />
            </Pressable>}
          </View>
          {isIncoming(viewedMoment) && (
            <View style={styles.viewerReply}>
              <AddYourSideButton onPress={() => {
                setViewerId(null);
                router.push({ pathname: '/reply/[id]', params: { id: viewedMoment.id } });
              }} />
            </View>
          )}
          <View style={styles.viewerPhoto}>
            <View style={styles.viewerMoment}>
              <MomentComposition
                reserveSecond={viewedMoment.layout !== 'full' && Boolean(viewedMoment.side_one_url)}
                first={{ uri: viewedMoment.side_one_url, path: viewedMoment.side_one_path }}
                second={{ uri: viewedMoment.side_two_url, path: viewedMoment.side_two_path }} layout={viewedMoment.layout} />
            </View>
          </View>
        </Screen>
        </SafeAreaProvider>
      </Modal>}
    </Screen>
  );
}
const styles = StyleSheet.create({
  viewerHeader: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: space.md, paddingTop: space.sm },
  viewerPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  gridPhoto: { alignItems: 'center', justifyContent: 'center' },
  viewerReply: { alignItems: 'center', paddingBottom: space.md },
  header: { paddingBottom: 18 },
  spaces: { gap: 8, paddingHorizontal: space.md, paddingBottom: 12 },
  spaceChip: { minHeight: 40, maxWidth: 180, paddingHorizontal: 15, borderRadius: 20, backgroundColor: '#EEECE7', flexDirection: 'row', alignItems: 'center', gap: 5 },
  spaceChipSelected: { backgroundColor: '#171717' },
  chainSpace: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#171717', backgroundColor: '#FFFFFF' },
  chainList: { gap: 8, paddingTop: 12 },
  chainItem: { height: 38, maxWidth: 190, borderRadius: 19, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FFFFFF', borderWidth: StyleSheet.hairlineWidth, borderColor: '#DDD9D2' },
  chainState: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#96938E' },
  chainStateLive: { backgroundColor: '#171717' },
  chainTitle: { maxWidth: 125, color: '#171717', fontSize: 13, fontWeight: '700' },
  chainCount: { color: '#6F6C67', fontSize: 12 },
  spaceLabel: { color: '#171717', fontWeight: '700', fontSize: 14 },
  spaceLabelSelected: { color: '#FFFFFF' },
  newSpace: { backgroundColor: 'transparent', borderWidth: StyleSheet.hairlineWidth, borderColor: '#DDD9D2' },
  spacing: { height: 18 },
  content: { paddingBottom: 120 },
  listPane: { flex: 1 },
  journalHeader: { paddingHorizontal: space.lg, paddingTop: 14, paddingRight: space.md + tabActionSize * 2 + 12, marginBottom: 4, gap: 3 },
  jelloLogo: { width: 112, height: 46 },
  wordmark: { color: '#171717', fontSize: 34, lineHeight: 44, fontWeight: '900', letterSpacing: -2.2 },
  sortButton: { width: tabActionSize, height: tabActionSize, alignItems: 'center', justifyContent: 'center', borderRadius: tabActionSize / 2, backgroundColor: '#EEECE7' },
  dateGroups: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: space.md },
  dateGroup: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  groupEdge: { flex: 1, minWidth: 0 },
  groupLeft: { alignItems: 'flex-end' },
  groupRight: { alignItems: 'flex-start' },
  dateGroupLabel: { color: '#171717', fontWeight: '700' },
  selectedDateGroup: { backgroundColor: '#DDD9D2' },
  gridHeading: { alignSelf: 'center', fontWeight: '700', fontSize: 18 },
  gridRow: { alignSelf: 'center', flexDirection: 'row', gap: 4 },
  gridSpacing: { height: 7 },
  yearGridSpacing: { height: 2 },
  yearHeading: { paddingTop: 12, paddingBottom: 5 },
  yearPhoto: { overflow: 'hidden', borderRadius: 12, backgroundColor: '#EEECE7' },
  editorialTitle: { fontFamily: Platform.OS === 'ios' ? 'Arial Rounded MT Bold' : 'sans-serif', fontSize: 25, letterSpacing: -0.8 },
  journalRail: { alignSelf: 'flex-start', flexDirection: 'row', gap: StyleSheet.hairlineWidth, marginHorizontal: space.md, borderRadius: 17, borderCurve: 'continuous', overflow: 'hidden' },
  dayTile: { minWidth: 44, aspectRatio: 0.78, maxHeight: 112, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dayLabel: { position: 'absolute', bottom: 5, color: '#FFFFFF', backgroundColor: '#00000080', borderRadius: 5, fontSize: 11, fontWeight: '600', paddingHorizontal: 4 },
  emptyNote: { marginHorizontal: space.md, fontSize: 15, lineHeight: 22 },
  emptyJournal: { alignItems: 'center', paddingHorizontal: space.md, paddingTop: 20, gap: 8 },
  emptyTitle: { fontSize: 24, lineHeight: 29, fontWeight: '700', textAlign: 'center' },
  emptyCaption: { maxWidth: 270, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  friendByline: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 7 },
  bylineFriend: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7 },
  momentFrame: { aspectRatio: 1, overflow: 'hidden', borderRadius: 18, backgroundColor: '#EEECE7' },
  viewerMoment: { width: '92%', maxWidth: 420, aspectRatio: 1, borderRadius: 24, overflow: 'hidden', backgroundColor: '#18181A' },
  bylineAvatar: { width: 23, height: 23, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bylineName: { flex: 1, fontWeight: '600', fontSize: 13 },
  bylineDate: { fontSize: 12 },
  pendingRow: { minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 8 },
  replyLink: { minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' },
  meta: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    minHeight: 62,
    paddingHorizontal: 13,
    borderRadius: radius.md,
    backgroundColor: '#19171DC9',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaCopy: { flex: 1 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  time: { color: colors.text, marginTop: 2, fontSize: 12 },
  actionButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF14',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
