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

    // A finger needs more room than a mouse, so a plain control grows on a touch screen.
    'button, select, summary, input:not([type=checkbox], [type=radio])': {
      _touch: { minHeight: '11' },
    },
    summary: { _touch: { alignContent: 'center' } },

    // The reset takes the outline off a text box, which leaves nothing on the page to tap.
    'input:not([type=checkbox], [type=radio], [type=file], [type=range]), textarea': {
      borderColor: 'borderStrong',
      borderWidth: '1px',
      paddingInline: '2',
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
      tokens: { sizes: { appBar: { value: '3rem' } } },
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
