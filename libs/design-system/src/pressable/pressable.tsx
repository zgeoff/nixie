import type { ComponentProps } from 'react';
import type { IconName } from '../icon/icon.tsx';
import { PressButton } from '../press-button/press-button.tsx';
import { PressFace, buildPressRootStyles } from './press-face.tsx';
import type { PressableKind, PressableSize } from './types.ts';

interface SharedPressableProps extends Omit<
  ComponentProps<'button'>,
  'aria-label' | 'children' | 'className' | 'style'
> {
  readonly kind: PressableKind;
  readonly size: PressableSize;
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
  const pressed = buttonProps['aria-pressed'];
  const look = { isPressed: pressed === true || pressed === 'true', kind, shape, size };

  return (
    <PressButton {...buttonProps} className={buildPressRootStyles(look)}>
      <PressFace {...look} icon={icon} words={label} />
    </PressButton>
  );
}
