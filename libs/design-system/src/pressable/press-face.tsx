import { match } from 'ts-pattern';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';
import { css, cva, cx } from '../styled-system/css';
import type { PressableKind, PressableShape, PressableSize } from './types.ts';

const rootStyles = cva({
  base: { borderRadius: 'round', maxWidth: 'full', minWidth: '0' },
  variants: {
    shape: { pill: {}, round: {} },
    size: {
      large: { height: '48px' },
      medium: { height: '44px' },
      small: {
        height: '40px',
        minHeight: '0',
        _touch: { _before: { content: '""', position: 'absolute', inset: '-2px' } },
      },
    },
  },
  compoundVariants: [
    { css: { width: '40px' }, shape: 'round', size: 'small' },
    { css: { width: '44px' }, shape: 'round', size: 'medium' },
    { css: { width: '48px' }, shape: 'round', size: 'large' },
  ],
});

const shellStyles = cva({
  base: { borderRadius: 'round', minWidth: '0' },
  variants: {
    kind: {
      pink: { backgroundColor: 'lip.pink' },
      plain: { backgroundColor: 'lip.plain' },
      quiet: { backgroundColor: 'var(--press-lip)' },
      sky: { backgroundColor: 'lip.sky' },
    },
  },
});

// The face keeps its height when the shell shrinks, so the lip under it closes. Each measure is that
// of a dark face, which has no ring round it, less the ring of a light one.
const faceStyles = cva({
  base: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: '7px',
    justifyContent: 'center',
    minWidth: '0',
    whiteSpace: 'nowrap',
  },
  variants: {
    kind: {
      pink: { backgroundColor: 'bright.pink', color: 'text.onBright' },
      plain: { backgroundColor: 'bg.raised', color: 'text' },
      quiet: { backgroundColor: 'var(--press-face)', color: 'var(--press-words)' },
      sky: { backgroundColor: 'bright.sky', color: 'text.onBright' },
    },
    shape: { pill: {}, round: {} },
    size: {
      large: {
        borderBottomRadius: 'calc(24px - {borderWidths.press})',
        height: 'calc(42px - 2 * {borderWidths.press})',
        textStyle: 'pressLarge',
      },
      medium: {
        borderBottomRadius: 'calc(22px - {borderWidths.press})',
        height: 'calc(39px - 2 * {borderWidths.press})',
      },
      small: {
        borderBottomRadius: 'calc(20px - {borderWidths.press})',
        height: 'calc(35px - 2 * {borderWidths.press})',
        textStyle: 'pressSmall',
      },
    },
  },
  compoundVariants: [
    {
      css: { paddingInline: 'calc(17.5px - {borderWidths.press})' },
      shape: 'pill',
      size: 'small',
    },
    {
      css: { paddingInline: 'calc(18.5px - {borderWidths.press})' },
      shape: 'pill',
      size: 'medium',
    },
    {
      css: { paddingInline: 'calc(20.5px - {borderWidths.press})' },
      shape: 'pill',
      size: 'large',
    },
  ],
});

const mediumWords = css({ textStyle: 'press' });
const mediumBrightWords = css({ textStyle: 'pressBright' });

const arrowStyles = css({
  width: '8px',
  height: '8px',
  marginInlineStart: '2px',
  marginInlineEnd: '2px',
  flexShrink: 0,
  borderBlockStartWidth: '2px',
  borderInlineEndWidth: '2px',
  borderColor: 'currentColor',
  transform: 'rotate(45deg)',
});

// A quiet one shows its words alone, and the face, lip and outline of a plain one under a pointer.
const shownFace = {
  '--press-face': '{colors.bg.raised}',
  '--press-line': '{colors.border.press}',
  '--press-lip': '{colors.lip.plain}',
  '--press-sheen': '{colors.sheen.plain}',
  '--press-words': '{colors.text}',
};

const quietStyles = css({
  '--press-face': 'transparent',
  '--press-line': 'transparent',
  '--press-lip': 'transparent',
  '--press-sheen': 'transparent',
  '--press-words': '{colors.text.muted}',
  _hoverable: { '&:hover:not(:disabled, [aria-disabled=true])': shownFace },
  '&:active:not(:disabled, [aria-disabled=true])': shownFace,
});

interface PressLook {
  readonly isPressed: boolean;
  readonly kind: PressableKind;
  readonly shape: PressableShape;
  readonly size: PressableSize;
}

// The styles of the button or link round a face. Its shell and face read their travel from it.
export function buildPressRootStyles(look: PressLook): string {
  return cx(
    pressTravelStyles,
    focusRingStyles,
    rootStyles({ shape: look.shape, size: look.size }),
    pickShownKind(look) === 'quiet' && quietStyles,
  );
}

interface PressFaceProps extends PressLook {
  readonly hasArrow?: boolean;
  readonly icon: IconName | undefined;
  readonly words: string | null;
}

export function PressFace(props: PressFaceProps) {
  const size = props.size;
  const shownKind = pickShownKind(props);

  const sheenSize = match(size)
    .with('large', () => '48' as const)
    .with('medium', () => '44' as const)
    .with('small', () => '40' as const)
    .exhaustive();

  const sheenTone = match(shownKind)
    .with('plain', 'quiet', (tone) => tone)
    .with('pink', 'sky', () => 'bright' as const)
    .exhaustive();

  // The weight of the words follows the kind, so a press that turns it on or off moves nothing.
  const wordsStyles = match(props.kind)
    .with('plain', 'quiet', () => mediumWords)
    .with('pink', 'sky', () => mediumBrightWords)
    .exhaustive();

  return (
    <span className={cx(pressShellStyles, shellStyles({ kind: shownKind }))}>
      <span
        className={cx(
          faceStyles({ kind: shownKind, shape: props.shape, size }),
          size === 'medium' && wordsStyles,
        )}
      >
        {props.icon !== undefined && <Icon name={props.icon} size="21" />}
        {props.words === null ? null : (
          <span className={css({ truncate: true })}>{props.words}</span>
        )}
        {props.hasArrow === true && <span aria-hidden="true" className={arrowStyles} />}
      </span>
      <Sheen size={sheenSize} tone={sheenTone} />
    </span>
  );
}

// A pressed one is drawn as a sky one, like the chosen part of a segmented control.
function pickShownKind(look: PressLook): PressableKind {
  return look.isPressed ? 'sky' : look.kind;
}
