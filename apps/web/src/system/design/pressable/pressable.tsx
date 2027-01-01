import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { css, cva, cx } from '../../../styled-system/css';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';

const buttonStyles = cva({
  base: { borderRadius: 'round', maxWidth: 'full', minWidth: '0' },
  variants: {
    shape: { pill: {}, round: {} },
    size: {
      large: { height: '48px' },
      medium: { height: '44px' },
      menu: { height: '46px' },

      // the notch of the approval card, which leaves room round a dark button and none round a light one
      notch: { height: 'calc(44px + 2 * {borderWidths.press})' },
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
    { css: { width: '46px' }, shape: 'round', size: 'menu' },
    { css: { width: '48px' }, shape: 'round', size: 'large' },
  ],
});

const shellStyles = cva({
  base: { borderRadius: 'round', minWidth: '0' },
  variants: {
    kind: {
      pink: { backgroundColor: 'lip.pink' },
      plain: { backgroundColor: 'lip.plain' },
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
      menu: {
        borderBottomRadius: 'calc(23px - {borderWidths.press})',
        height: 'calc(41px - 2 * {borderWidths.press})',
      },
      notch: {
        borderBottomRadius: '22px',
        height: 'calc(39px - 0.5 * {borderWidths.press})',
        textStyle: 'pressLarge',
      },
      small: {
        borderBottomRadius: 'calc(20px - {borderWidths.press})',
        height: 'calc(35px - 2 * {borderWidths.press})',
        textStyle: 'pressSmall',
      },
    },
  },
  compoundVariants: [
    { css: { textStyle: 'press' }, kind: 'plain', size: 'medium' },
    { css: { textStyle: 'pressBright' }, kind: ['pink', 'sky'], size: 'medium' },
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
      size: ['large', 'notch'],
    },
  ],
});

interface SharedPressableProps extends Omit<
  ComponentProps<'button'>,
  'aria-label' | 'children' | 'className' | 'style'
> {
  readonly kind: 'pink' | 'plain' | 'sky';
  readonly size: 'large' | 'medium' | 'menu' | 'notch' | 'small';
}

interface PillPressableProps extends SharedPressableProps {
  readonly 'aria-label'?: string;
  readonly icon?: IconName;
  readonly label: string;
  readonly shape?: 'pill';
}

interface RoundPressableProps extends SharedPressableProps {
  readonly 'aria-label': string;
  readonly icon: IconName;
  readonly shape: 'round';
}

export type PressableProps = PillPressableProps | RoundPressableProps;

export function Pressable(props: PressableProps) {
  const { icon, kind, shape = 'pill', size, ...rest } = props;
  const { label, ...buttonProps } = { label: null, ...rest };

  const sheenSize = match(size)
    .with('large', 'notch', () => '48' as const)
    .with('medium', () => '44' as const)
    .with('menu', () => '46' as const)
    .with('small', () => '40' as const)
    .exhaustive();

  const sheenTone = match(kind)
    .with('plain', () => 'plain' as const)
    .with('pink', 'sky', () => 'bright' as const)
    .exhaustive();

  return (
    <button
      type="button"
      {...buttonProps}
      className={cx(pressTravelStyles, focusRingStyles, buttonStyles({ shape, size }))}
    >
      <span className={cx(pressShellStyles, shellStyles({ kind }))}>
        <span className={faceStyles({ kind, shape, size })}>
          {icon !== undefined && <Icon name={icon} size={size === 'menu' ? '22' : '21'} />}
          {label === null ? null : <span className={css({ truncate: true })}>{label}</span>}
        </span>
        <Sheen size={sheenSize} tone={sheenTone} />
      </span>
    </button>
  );
}
