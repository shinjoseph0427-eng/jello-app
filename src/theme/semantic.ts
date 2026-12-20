import { PlatformColor } from 'react-native';

type ForegroundRoles = {
  primary: string;
  secondary: string;
  tertiary: string;
  placeholder: string;
  separator: string;
};

/**
 * Foreground roles are selected by the surface underneath the content.
 * Do not solve contrast by tinting the full-screen MeshGradient.
 */
export const foreground: Record<'ambient' | 'light' | 'media', ForegroundRoles> = {
  ambient: {
    primary: '#FFFFFF',
    secondary: '#FFFFFFD9',
    tertiary: '#FFFFFFBF',
    placeholder: '#FFFFFFB8',
    separator: '#FFFFFF38',
  },
  light: {
    primary: '#191A1D',
    secondary: '#55585F',
    tertiary: '#696D75',
    placeholder: '#777A80',
    separator: '#D9DBDF',
  },
  media: {
    primary: '#FFFFFF',
    secondary: '#FFFFFFD9',
    tertiary: '#FFFFFFBF',
    placeholder: '#FFFFFFB8',
    separator: '#FFFFFF52',
  },
};

/** Apple semantic colors for components rendered on an adaptive system surface. */
export const systemForeground = {
  primary: PlatformColor('labelColor'),
  secondary: PlatformColor('secondaryLabelColor'),
  tertiary: PlatformColor('tertiaryLabelColor'),
  placeholder: PlatformColor('placeholderTextColor'),
  separator: PlatformColor('separatorColor'),
} as const;

export const controlState = {
  actionBackground: '#242426',
  actionForeground: '#FFFFFF',
  pressedOpacity: 0.72,
  disabledOpacity: 0.46,
  minimumTouchTarget: 44,
} as const;

