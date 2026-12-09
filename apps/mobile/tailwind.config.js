const { palette } = require('./src/theme/palette');

const fg = (base, fore) => ({ DEFAULT: palette[base], foreground: palette[fore] });

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // Light theme only for now; 'class' lets NativeWind's runtime set the scheme without throwing on web.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: palette.background,
        foreground: palette.foreground,
        card: fg('card', 'cardForeground'),
        primary: fg('primary', 'primaryForeground'),
        secondary: fg('secondary', 'secondaryForeground'),
        muted: fg('muted', 'mutedForeground'),
        accent: fg('accent', 'accentForeground'),
        slate: fg('slate', 'slateForeground'),
        success: fg('success', 'successForeground'),
        warning: fg('warning', 'warningForeground'),
        destructive: fg('destructive', 'destructiveForeground'),
        border: palette.border,
        input: palette.input,
        ring: palette.ring,
        easy: palette.difficultyEasy,
        moderate: palette.difficultyModerate,
        hard: palette.difficultyHard,
        epic: palette.difficultyEpic,
      },
      fontFamily: {
        // Lato — headings, titles, stats. (Lato ships no 500 weight; "medium" maps to Regular.)
        lato: ['Lato_400Regular'],
        'lato-bold': ['Lato_700Bold'],
        'lato-black': ['Lato_900Black'],
        // Open Sans — body, labels, buttons
        sans: ['OpenSans_400Regular'],
        'sans-medium': ['OpenSans_500Medium'],
        'sans-semibold': ['OpenSans_600SemiBold'],
        'sans-bold': ['OpenSans_700Bold'],
        // Oswald — condensed display type for onboarding headlines
        display: ['Oswald_700Bold'],
        'display-semibold': ['Oswald_600SemiBold'],
      },
      fontSize: {
        hero: ['32px', { lineHeight: '38px' }],
        h1: ['26px', { lineHeight: '32px' }],
        h2: ['20px', { lineHeight: '26px' }],
        h3: ['17px', { lineHeight: '22px' }],
        body: ['14px', { lineHeight: '20px' }],
        caption: ['12px', { lineHeight: '16px' }],
        meta: ['10px', { lineHeight: '14px' }],
      },
      borderRadius: {
        control: '8px',
        input: '12px',
        card: '16px',
        promo: '20px',
        sheet: '24px',
      },
    },
  },
  plugins: [],
};
