// Design tokens for values that can't be expressed as Tailwind classes
// (icon colours, SVG fills, shadows, Reanimated values).
// Colours come from palette.js — change them there, never here.
import { Platform } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { palette } = require('./palette') as { palette: Record<string, string> };

export type ColorToken = keyof typeof colors;

export const colors = {
  background: palette.background,
  foreground: palette.foreground,
  card: palette.card,
  primary: palette.primary,
  primaryForeground: palette.primaryForeground,
  secondary: palette.secondary,
  secondaryForeground: palette.secondaryForeground,
  muted: palette.muted,
  mutedForeground: palette.mutedForeground,
  accent: palette.accent,
  border: palette.border,
  ring: palette.ring,
  slate: palette.slate,
  slateForeground: palette.slateForeground,
  success: palette.success,
  warning: palette.warning,
  destructive: palette.destructive,
  easy: palette.difficultyEasy,
  moderate: palette.difficultyModerate,
  hard: palette.difficultyHard,
  epic: palette.difficultyEpic,
  mapLand: palette.mapLand,
  mapWater: palette.mapWater,
  mapPark: palette.mapPark,
  mapRoad: palette.mapRoad,
  white: '#FFFFFF',
  scrim: 'rgba(25, 33, 38, 0.55)',
} as const;

/** 4px spacing grid. space[4] === 16 */
export const space = (n: number) => n * 4;

export const radius = {
  control: 8,
  input: 12,
  card: 16,
  promo: 20,
  sheet: 24,
  full: 999,
} as const;

export const iconSize = {
  inline: 14,
  small: 16,
  standard: 20,
  nav: 22,
  action: 26,
} as const;

export const iconStroke = {
  regular: 1.6,
  selected: 2,
} as const;

export const fonts = {
  lato: 'Lato_400Regular',
  latoBold: 'Lato_700Bold',
  latoBlack: 'Lato_900Black',
  sans: 'OpenSans_400Regular',
  sansMedium: 'OpenSans_500Medium',
  sansSemiBold: 'OpenSans_600SemiBold',
  sansBold: 'OpenSans_700Bold',
  display: 'Oswald_700Bold',
  displaySemiBold: 'Oswald_600SemiBold',
} as const;

export const dimensions = {
  tabBarHeight: 64,
  buttonHeight: { sm: 36, md: 48, lg: 56 },
  inputHeight: 48,
  touchTarget: 44,
  screenPadding: 20,
} as const;

/** Elevation levels. Soft, cool shadows like the reference — never heavy black drop-shadows. */
const makeShadow = (y: number, blur: number, opacity: number, elevation: number) =>
  Platform.select({
    web: { boxShadow: `0px ${y}px ${blur}px rgba(25, 33, 38, ${opacity})` },
    default: {
      shadowColor: palette.foreground,
      shadowOffset: { width: 0, height: y },
      shadowOpacity: opacity,
      shadowRadius: blur / 2,
      elevation,
    },
  }) as object;

export const shadow = {
  none: {},
  sm: makeShadow(2, 8, 0.06, 2),
  md: makeShadow(6, 20, 0.08, 4),
  lg: makeShadow(12, 32, 0.14, 10),
} as const;

export const motion = {
  pressScale: 0.97,
  fast: 150,
  base: 240,
  slow: 420,
  spring: { damping: 18, stiffness: 220, mass: 0.8 },
} as const;
