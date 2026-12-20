import { Platform, StyleSheet, type TextStyle } from 'react-native';
import { AppTheme } from './AppTheme';

export const colors = { canvas: AppTheme.ambient, surface: AppTheme.surface, raised: AppTheme.elevated, text: AppTheme.foreground, secondary: AppTheme.secondary, hairline: AppTheme.separator, apricot: AppTheme.accent, peach: '#B4AA98', lavender: '#A7ACA4', success: '#B9D2BD', danger: '#FFB4AE' } as const;
export const space = { xs: 6, sm: 10, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 12, md: 20, lg: 30, pill: 999 } as const;
export const roundedLabelFont = 'System';
export const paperHeadingFont = Platform.select({ ios: 'System', android: 'sans-serif', default: 'system-ui, sans-serif' });
export const paperActionText = { fontFamily: paperHeadingFont, fontWeight: '700' } as const;
export const paperActionSurface = {
  backgroundColor: AppTheme.accent,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: AppTheme.accent,
} as const;
export const neutralActionSurface = {
  backgroundColor: colors.raised,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: AppTheme.separator,
} as const;

/** Editorial type scale (native iOS system font). Display sizes are used sparingly. */

export const type: Record<'display' | 'title' | 'headline' | 'body' | 'caption' | 'eyebrow' | 'count', TextStyle> = {
  display: { fontSize: 44, lineHeight: 46, fontWeight: '700', letterSpacing: -1.6 },
  title: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.9 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  count: { fontSize: 64, lineHeight: 66, fontWeight: '300', letterSpacing: -2.5, fontVariant: ['tabular-nums'] },
};

/** Lighter neutral for non-essential text only (fails AA on paper for body copy). */
export const tertiaryText = AppTheme.tertiary;
