import { defineConfig } from '@pandacss/dev';
import { themePalette } from './src/system/theme/theme-palette.ts';

export default defineConfig({
  conditions: { extend: { dark: '[data-theme=dark] &', touch: '@media (pointer: coarse)' } },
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
      backgroundColor: 'surface',
      borderColor: 'borderStrong',
      borderRadius: 'xl',
      borderWidth: '1px',
      color: 'text',
      maxWidth: '100%',
      paddingBlock: '1.5',
      paddingInline: '3',
    },
    'input[type=checkbox], input[type=radio]': {
      _touch: { flexShrink: '0', height: '5', width: '5' },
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
      tokens: {
        fonts: {
          name: { value: 'Gabarito, sans-serif' },
          words: { value: "'DM Sans', sans-serif" },
        },
        sizes: { appBar: { value: '3rem' } },
      },
      semanticTokens: {
        colors: Object.fromEntries(
          Object.entries(themePalette).map(([name, colours]) => [
            name,
            { value: { _dark: colours.dark, base: colours.light } },
          ]),
        ),
      },
    },
  },
});
