import { Button, Form, Host, Section, Text, Toggle, VStack } from '@expo/ui/swift-ui';
import { buttonStyle, disabled, foregroundStyle, scrollContentBackground } from '@expo/ui/swift-ui/modifiers';
import type { NotificationCategory } from '@/features/clips/api';

type Props = {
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

export const nativeNotificationFormAvailable = true;

function ToggleLabel({ title, note }: { title: string; note: string }) {
  return <VStack alignment="leading" spacing={2}>
    <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'primary' })]}>{title}</Text>
    <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>{note}</Text>
  </VStack>;
}

export function NativeNotificationForm(props: Props) {
  const permissionOn = props.status === 'granted';
  return <Host seedColor="#FFFFFF" style={{ flex: 1 }} useViewportSizeMeasurement>
    <Form modifiers={[scrollContentBackground('hidden')]}>
      <Section title="System">
        <Toggle
          isOn={permissionOn}
          onIsOnChange={props.onPermission}
          modifiers={[disabled(!props.status || props.busy)]}
        >
          <ToggleLabel title="Push notifications" note={permissionOn ? 'Allowed by iOS' : 'Open iOS Settings to allow alerts'} />
        </Toggle>
        {(props.status === 'denied' || props.status === 'granted') && (
          <Button
            label={props.status === 'denied' ? 'Turn on in Settings' : 'Open Settings'}
            systemImage="gear"
            onPress={props.onOpenSettings}
            modifiers={[buttonStyle('plain'), disabled(props.busy)]}
          />
        )}
      </Section>
      <Section title="Reminders">
        <Toggle
          isOn={Boolean(props.reminder) && permissionOn}
          onIsOnChange={props.onReminder}
          modifiers={[disabled(props.reminder === undefined || !permissionOn)]}
        >
          <ToggleLabel title="Daily reminder" note="One quiet reminder between 11 am and 8 pm" />
        </Toggle>
      </Section>
      <Section title="Playback">
        <Toggle isOn={props.autoplay} onIsOnChange={props.onAutoplay}>
          <ToggleLabel title="Autoplay in Threads" note="Visible moments play silently" />
        </Toggle>
      </Section>
      <Section
        title="Notify me about"
        footer={<Text>{props.preferencesError ? 'Couldn’t load your choices.' : 'Turning a type off only stops its push alert.'}</Text>}
      >
        {props.categories.map((category) => (
          <Toggle
            key={category.value}
            isOn={category.enabled}
            onIsOnChange={(value) => props.onCategory(category.value, value)}
            modifiers={[disabled(!props.preferencesReady)]}
          >
            <ToggleLabel title={category.label} note={category.note} />
          </Toggle>
        ))}
      </Section>
    </Form>
  </Host>;
}
