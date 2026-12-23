import { definePreset } from '@pandacss/dev';
import presetBase from '@pandacss/preset-base';
import { colors } from './tokens/colors.ts';
import { motion } from './tokens/motion.ts';
import { borderWidths, radii, sizes, spacing } from './tokens/sizes.ts';
import { fonts, textStyles } from './tokens/text-styles.ts';

export const preset = definePreset({
  conditions: {
    dark: '[data-theme=dark] &',
    light: '[data-theme=light] &',
    phone: '@container screen (max-width: 599px)',
    calm: '@media (prefers-reduced-motion: reduce)',
    hoverable: '@media (hover: hover)',
  },
  globalCss: {
    // nothing moves over time for someone who asks their system for less motion
    '@media (prefers-reduced-motion: reduce)': {
      '*, *::before, *::after': {
        animationDuration: '0s !important',
        transitionDuration: '0s !important',
      },
    },
  },
  name: 'nixie',
  presets: [presetBase],
  theme: {
    keyframes: motion.keyframes,
    semanticTokens: { colors },
    textStyles,
    tokens: {
      borderWidths,
      durations: motion.durations,
      easings: motion.easings,
      fonts,
      radii,
      sizes,
      spacing,
    },
  },
});
