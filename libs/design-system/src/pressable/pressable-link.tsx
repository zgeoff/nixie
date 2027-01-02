import type { ComponentProps } from 'react';
import type { IconName } from '../icon/icon.tsx';
import { PressFace, buildPressRootStyles } from './press-face.tsx';
import type { PressableKind, PressableShape, PressableSize } from './types.ts';

export interface PressableLinkProps extends Omit<
  ComponentProps<'a'>,
  'children' | 'className' | 'style'
> {
  // A round one shows its icon alone, and names itself with these words.
  readonly label: string;
  readonly kind: PressableKind;
  readonly size: PressableSize;
  readonly shape?: PressableShape | undefined;
  readonly icon?: IconName | undefined;
  readonly arrow?: boolean | undefined;
}

// A link that looks like a pressable, for a press that opens another page.
export function PressableLink(props: PressableLinkProps) {
  const { arrow, icon, kind, label, shape = 'pill', size, ...linkProps } = props;
  const look = { isPressed: false, kind, shape, size };
  const isRound = shape === 'round';

  return (
    <a
      {...linkProps}
      aria-label={linkProps['aria-label'] ?? (isRound ? label : undefined)}
      className={buildPressRootStyles(look)}
    >
      <PressFace {...look} hasArrow={arrow === true} icon={icon} words={isRound ? null : label} />
    </a>
  );
}
