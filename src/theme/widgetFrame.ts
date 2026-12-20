export const widgetFrame = {
  width: 158,
  aspectRatio: 1,
  borderRadius: 24,
  borderCurve: 'continuous',
  overflow: 'hidden',
  alignSelf: 'center',
  backgroundColor: '#18181A',
} as const;

export const momentInsetScale = 0.64;

export function isInsetMoment(layout: string) {
  return layout === 'circle' || layout === 'rounded';
}

export function widgetSideRatio(layout: string) {
  if (layout === 'full' || isInsetMoment(layout)) return 1;
  return layout === 'top' || layout === 'bottom' ? 2 : 0.5;
}
