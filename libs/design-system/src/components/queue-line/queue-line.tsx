import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { TextAction } from '../text-action/text-action.tsx';

const lineStyles = css({
  alignItems: 'center',
  display: 'flex',
  justifyContent: 'space-between',
  width: 'full',
});

const countStyles = css({ color: 'text.muted', textStyle: 'note' });

export interface QueueLineProps extends Omit<
  ComponentProps<'div'>,
  'children' | 'className' | 'style'
> {
  readonly count: number;
  readonly onSeeAll: () => void;
}

export function QueueLine(props: QueueLineProps) {
  const { count, onSeeAll, ...divProps } = props;

  if (count === 0) {
    return null;
  }

  return (
    <div {...divProps} className={lineStyles}>
      <p className={countStyles}>{count} more waiting</p>
      <TextAction onClick={onSeeAll} size="note">
        See all
      </TextAction>
    </div>
  );
}
