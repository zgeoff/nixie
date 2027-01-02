import { defineConfig } from '@pandacss/dev';
import { borderWidths } from './src/system/design/tokens/border-widths.ts';
import { colors } from './src/system/design/tokens/colors.ts';
import { fonts } from './src/system/design/tokens/fonts.ts';
import { motion } from './src/system/design/tokens/motion.ts';
import { radii } from './src/system/design/tokens/radii.ts';
import { spacing } from './src/system/design/tokens/spacing.ts';
import { textStyles } from './src/system/design/tokens/text-styles.ts';
import { themed } from './src/system/design/tokens/themed.ts';
import { themePalette } from './src/system/theme/theme-palette.ts';

export default defineConfig({
  conditions: {
    extend: {
      dark: '[data-theme=dark] &',
      light: '[data-theme=light] &',
      touch: '@media (pointer: coarse)',
      phone: '@media (max-width: 599px)',
      calm: '@media (prefers-reduced-motion: reduce)',
      hoverable: '@media (hover: hover)',
    },
  },
  exclude: ['./src/styled-system/**'],
  globalCss: {
    // Panda's reset borders every element in this colour, so a bare borderWidth needs no colour.
    html: { colorScheme: 'light', '--global-color-border': '{colors.border}' },
    '[data-theme=dark]': { colorScheme: 'dark' },
    body: { backgroundColor: 'canvas', color: 'text' },
    'h1, h2, h3, h4, h5, h6': { fontFamily: 'name', fontWeight: 'semibold', lineHeight: '1.2' },
    'button, summary, select': { cursor: 'pointer' },
    'button:disabled, select:disabled': { cursor: 'not-allowed' },
    ':focus-visible': {
      outline: '2px solid',
      outlineColor: 'link',
      outlineOffset: '2px',
    },
    '@media (prefers-reduced-motion: reduce)': {
      '*, *::before, *::after': {
        animationDuration: '0s !important',
        transitionDuration: '0s !important',
      },
    },

    // A finger needs more room than a mouse, so a plain control grows on a touch screen.
    'button, select, summary, input:not([type=checkbox], [type=radio])': {
      _touch: { minHeight: '11' },
    },
    summary: { _touch: { alignContent: 'center' } },

    // The reset takes the outline off a text box, which leaves nothing on the page to tap.
    'input:not([type=checkbox], [type=radio], [type=file], [type=range]), textarea, select': {
      backgroundColor: 'bg.raised',
      borderColor: 'borderStrong',
      borderRadius: 'block',
      minWidth: '0',
      fontSize: '1rem',
      _disabled: { opacity: '0.62' },
      _placeholder: { color: 'text.muted' },
      borderWidth: '1px',
      color: 'text',
      maxWidth: '100%',
      paddingBlock: '2',
      paddingInline: '3',
    },
    'input:not([type=checkbox], [type=radio], [type=file], [type=range], [type=search]), textarea, select':
      {
        minHeight: '44px',
        borderWidth: '1.5px',
        _focusVisible: {
          outline: '3px solid',
          outlineColor: 'bright.sky',
          outlineOffset: '2px',
          borderColor: 'border.focus',
        },
        '&[aria-invalid=true]': {
          borderColor: 'bright.pink',
          boxShadow: 'inset 0 0 0 1px {colors.bright.pink}',
        },
      },
    'select:not([multiple], [size])': {
      appearance: 'none',
      paddingInlineEnd: '35px',
      paddingBlock: '8px',
      textOverflow: 'ellipsis',
      backgroundImage:
        'linear-gradient(45deg, transparent 45%, currentColor 45%, currentColor 72%, transparent 72%), linear-gradient(135deg, transparent 28%, currentColor 28%, currentColor 55%, transparent 55%)',
      backgroundSize: '7px 8px, 7px 8px',
      backgroundPosition: 'right 19px center, right 13px center',
      backgroundRepeat: 'no-repeat',
      '@media (forced-colors: active)': { appearance: 'auto', backgroundImage: 'none' },
    },
    '@supports (appearance: base-select)': {
      'select:not([multiple], [size]), select:not([multiple], [size])::picker(select)': {
        appearance: 'base-select',
      },
      'select:not([multiple], [size])': {
        alignItems: 'center',
        lineHeight: '1.4',
      },
      'select:not([multiple], [size])::picker-icon': { display: 'none' },
      'select:not([multiple], [size])::picker(select)': {
        backgroundColor: 'bg.card',
        color: 'text',
        borderWidth: 'block',
        borderStyle: 'solid',
        borderColor: 'border.card',
        borderRadius: 'panel',
        boxShadow: '4px 5px 0 {colors.bg.slip}',
        minWidth: 'min(12rem, 92vw)',
        maxWidth: 'calc(100vw - 1.5rem)',
        maxHeight: 'min(22rem, 48dvh)',
        padding: '1',
        marginBlock: '1',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        scrollbarWidth: 'thin',
      },
      'select:not([multiple], [size]) option': {
        fontFamily: 'words',
        fontWeight: 'normal',
        fontSize: '1rem',
        borderRadius: 'block',
        lineHeight: '1.4',
        minHeight: '10',
        _touch: { minHeight: '11' },
        alignItems: 'center',
        paddingBlock: '1.5',
        paddingInline: '3',
        gap: '2',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
        cursor: 'pointer',
        '&:checked': { backgroundColor: 'bg.slip', fontWeight: 'semibold' },
        '&:hover:not(:disabled), &:focus-visible': {
          backgroundColor: 'bright.sky',
          color: 'text.onBright',
          outline: 'none',
        },
        _disabled: { color: 'text.muted', cursor: 'not-allowed' },
      },
    },
    'input[type=file]': { maxWidth: '100%', minWidth: '0', color: 'text.muted', fontSize: 'sm' },
    'input[type=file]::file-selector-button': {
      border: '1px solid',
      borderColor: 'borderStrong',
      borderRadius: 'round',
      color: 'text',
      backgroundColor: 'bg.raised',
      cursor: 'pointer',
      fontFamily: 'name',
      fontWeight: 'semibold',
      paddingBlock: '2',
      paddingInline: '4',
      marginInlineEnd: '3',
    },
    'input[type=checkbox], input[type=radio]': {
      accentColor: 'link',
      flexShrink: '0',
      height: '4',
      width: '4',
      cursor: 'pointer',
      _touch: { height: '5', width: '5' },
    },
    'label:has(> input[type=checkbox], > input[type=radio])': { _touch: { minHeight: '11' } },
  },
  include: ['./src/**/*.{ts,tsx}'],
  jsxFramework: 'react',
  outdir: 'src/styled-system',
  preflight: true,
  presets: ['@pandacss/preset-base', '@pandacss/preset-panda'],
  shorthands: false,
  theme: {
    extend: {
      keyframes: motion.keyframes,
      textStyles,
      tokens: {
        borderWidths,
        durations: motion.durations,
        easings: motion.easings,
        fonts,
        radii,
        spacing,
        sizes: { appBar: { value: '3.75rem' } },
      },
      semanticTokens: {
        ...themed,
        colors: {
          ...Object.fromEntries(
            Object.entries(themePalette).map(([name, colours]) => [
              name,
              { value: { _dark: colours.dark, base: colours.light } },
            ]),
          ),
          ...colors,
          border: { DEFAULT: colors.border.hairline, ...colors.border },
        },
      },
    },
  },
});
