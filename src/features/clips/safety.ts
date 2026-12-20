import { Alert } from 'react-native';
import { blockUser } from '@/features/jello/api';
import { reportSharedMedia, type ReportReason } from './api';

const reasons: { label: string; value: ReportReason }[] = [
  { label: 'Nudity or sexual content', value: 'nudity' },
  { label: 'Harassment or bullying', value: 'harassment' },
  { label: 'Violence', value: 'violence' },
  { label: 'Spam', value: 'spam' },
  { label: 'Something else', value: 'other' },
];

/** Report a shared clip or photo, then offer to block the person. Calls onBlocked after a block. */
export function promptReportMedia(kind: 'group_post' | 'together' | 'chain', id: string, ownerId: string, ownerName: string, onBlocked?: () => void) {
  Alert.alert('Report this clip', 'Reports are private. The person won’t know who reported them.', [
    ...reasons.map((reason) => ({
      text: reason.label,
      onPress: () => {
        void reportSharedMedia(kind, id, reason.value)
          .then(() => Alert.alert('Thanks for reporting', `Do you also want to block ${ownerName}?`, [
            { text: 'Not now', style: 'cancel' },
            { text: 'Block', style: 'destructive', onPress: () => void blockUser(ownerId).then(() => onBlocked?.()).catch(() => Alert.alert('Couldn’t block', 'Try again.')) },
          ]))
          .catch(() => Alert.alert('Report not sent', 'Check your connection and try again.'));
      },
    })),
    { text: 'Cancel', style: 'cancel' },
  ]);
}

/** Block without reporting. */
export function promptBlock(ownerId: string, ownerName: string, onBlocked?: () => void) {
  Alert.alert(`Block ${ownerName}?`, 'You won’t see each other’s clips, and they can’t start moments with you.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Block', style: 'destructive', onPress: () => void blockUser(ownerId).then(() => onBlocked?.()).catch(() => Alert.alert('Couldn’t block', 'Try again.')) },
  ]);
}
