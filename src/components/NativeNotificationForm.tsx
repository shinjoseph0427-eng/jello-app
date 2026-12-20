import type { NotificationCategory } from '@/features/clips/api';

export type NativeNotificationFormProps = {
  status?: string;
  busy: boolean;
  reminder?: boolean;
  autoplay: boolean;
  categories: { value: NotificationCategory; label: string; note: string; enabled: boolean }[];
  preferencesReady: boolean;
  preferencesError: boolean;
  onPermission: () => void;
  onOpenSettings: () => void;
  onReminder: (value: boolean) => void;
  onAutoplay: (value: boolean) => void;
  onCategory: (category: NotificationCategory, value: boolean) => void;
};

export const nativeNotificationFormAvailable = false;

export function NativeNotificationForm(_props: NativeNotificationFormProps) {
  return null;
}
