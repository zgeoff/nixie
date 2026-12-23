import { cva, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import type { IconName } from '../icon/icon.tsx';
import { Icon } from '../icon/icon.tsx';
import { pressShellStyles } from '../press-travel/press-shell-styles.ts';
import { pressTravelStyles } from '../press-travel/press-travel-styles.ts';
import { Sheen } from '../sheen/sheen.tsx';

const buttonStyles = cva({
  variants: {
    shape: { pill: {}, round: {} },
    size: {
      large: { height: '48' },
      medium: { height: '44' },
      menu: { height: '46' },
      small: { height: '40' },
    },
  },
  compoundVariants: [
    { css: { width: '40' }, shape: 'round', size: 'small' },
    { css: { width: '44' }, shape: 'round', size: 'medium' },
    { css: { width: '46' }, shape: 'round', size: 'menu' },
    { css: { width: '48' }, shape: 'round', size: 'large' },
  ],
});

const shellStyles = cva({
  variants: {
    kind: {
      pink: { backgroundColor: 'lip.pink' },
      plain: { backgroundColor: 'lip.plain' },
      sky: { backgroundColor: 'lip.sky' },
    },
  },
});

// the face keeps its height when the shell shrinks, so the lip under it closes
const faceStyles = cva({
  base: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: '7',
    justifyContent: 'center',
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
      large: { borderBottomRadius: '[22px]', height: '[38px]', textStyle: 'pressLarge' },
      medium: { borderBottomRadius: '[20px]', height: '[35px]' },
      menu: { borderBottomRadius: '[21px]', height: '[37px]' },
      small: { borderBottomRadius: '[18px]', height: '[31px]', textStyle: 'pressSmall' },
    },
  },
  compoundVariants: [
    { css: { textStyle: 'press' }, kind: 'plain', size: 'medium' },
    { css: { textStyle: 'pressBright' }, kind: ['pink', 'sky'], size: 'medium' },
    { css: { paddingInline: '[15.5px]' }, shape: 'pill', size: 'small' },
    { css: { paddingInline: '[16.5px]' }, shape: 'pill', size: 'medium' },
    { css: { paddingInline: '[18.5px]' }, shape: 'pill', size: 'large' },
  ],
});

interface SharedPressableProps extends Omit<
  ComponentProps<'button'>,
  'aria-label' | 'children' | 'className' | 'style'
> {
  readonly kind: 'pink' | 'plain' | 'sky';
  readonly size: 'large' | 'medium' | 'menu' | 'small';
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
    .with('large', () => '48' as const)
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
          {label}
        </span>
        <Sheen size={sheenSize} tone={sheenTone} />
      </span>
    </button>
  );
}
