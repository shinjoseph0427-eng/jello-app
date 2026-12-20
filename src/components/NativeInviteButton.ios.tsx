import { Host, Label, ShareLink } from '@expo/ui/swift-ui';
import { buttonStyle, controlSize, frame, tint } from '@expo/ui/swift-ui/modifiers';
import { colors } from '@/theme/tokens';

type Props = { username: string };

export function NativeInviteButton({ username }: Props) {
  const clean = username.replace(/^@/, '');
  return <Host colorScheme="dark" seedColor={colors.apricot} style={{ height: 52 }}>
    <ShareLink
      item={`jello://friends?username=${encodeURIComponent(clean)}`}
      subject="Join me on Jello"
      message={`Add me on Jello as @${clean}. Everyday moments with your favorite people.`}
      modifiers={[buttonStyle('borderedProminent'), controlSize('large'), tint(colors.apricot), frame({ maxWidth: Infinity, minHeight: 52 })]}
    >
      <Label title="Share your Jello" systemImage="square.and.arrow.up" />
    </ShareLink>
  </Host>;
}
