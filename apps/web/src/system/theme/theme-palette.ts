import { colors } from '../design/tokens/colors.ts';

export const themePalette = {
  border: toPair(colors.border.hairline),
  borderStrong: { dark: '#9c9eaa', light: '#636990' },
  canvas: toPair(colors.bg.page),
  link: { dark: '#8fcbfa', light: '#21669b' },
  lipPink: toPair(colors.lip.pink),
  lipPlain: toPair(colors.lip.plain),
  lipSky: toPair(colors.lip.sky),
  onBright: toPair(colors.text.onBright),
  pink: toPair(colors.bright.pink),
  raised: toPair(colors.bg.raised),
  scrim: { dark: '#000000b3', light: '#00000080' },
  sky: toPair(colors.bright.sky),
  slip: toPair(colors.bg.slip),
  surface: { dark: '#202125', light: '#f6f7fb' },
  text: toPair(colors.text.DEFAULT),
  textMuted: toPair(colors.text.muted),
  yellow: toPair(colors.bright.yellow),
} as const;

function toPair(token: typeof colors.text.DEFAULT) {
  const darkMode = '_dark';

  return { light: token.value.base, dark: token.value[darkMode] };
}
