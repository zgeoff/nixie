import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';

const cardStyles = css({ position: 'relative', width: '[300px]' });

// inside the card's border, which the browser draws 2 wide
const insideStyles = css({ height: '[150px]', position: 'relative', width: '[296px]' });

const nameStyles = css({
  left: '20',
  position: 'absolute',
  textStyle: 'cardName',
  top: '[13px]',
});

const stateStyles = css({
  left: '20',
  overflow: 'hidden',
  position: 'absolute',
  right: '18',
  textOverflow: 'ellipsis',
  textStyle: 'menuItem',
  top: '[50px]',
  whiteSpace: 'nowrap',
});

const buttonsStyles = css({
  display: 'grid',
  gap: '12',
  gridTemplateColumns: '[1fr 1fr]',
  left: '18',
  position: 'absolute',
  top: '[86px]',
  width: '[260px]',
});

// the tasks under way rest on the top edge
const tasksStyles = css({
  height: '46',
  left: '0',
  overflow: 'visible',
  pointerEvents: 'none',
  position: 'absolute',
  top: '[-46px]',
  width: 'full',
});

const countStyles = css({ srOnly: true });

const taskBlocks = [
  { dark: { height: 11, y: 35 }, width: 62, x: 202, y: 33 },
  { dark: { height: 11, y: 22 }, width: 56, x: 210, y: 20 },
  {
    dark: { height: 11, transform: 'rotate(-4 203 9)', y: 9 },
    transform: 'rotate(-4 203 4)',
    width: 54,
    x: 203,
    y: 4,
  },
];

export interface StatusCardProps extends Omit<
  ComponentProps<'section'>,
  'children' | 'className' | 'style'
> {
  readonly onCall: () => void;
  readonly onFullView: () => void;
  readonly state: string;
  readonly tasks: number;
}

export function StatusCard(props: StatusCardProps) {
  const { onCall, onFullView, state, tasks, ...sectionProps } = props;

  return (
    <section aria-label="nixie" {...sectionProps} className={cardStyles}>
      <SlippedCard variant="card">
        <div className={insideStyles}>
          <p className={nameStyles}>nixie</p>
          <p className={stateStyles}>{state}</p>
          <div className={buttonsStyles}>
            <Pressable icon="call" kind="plain" label="Call" onClick={onCall} size="medium" />
            <Pressable kind="plain" label="Full view" onClick={onFullView} size="medium" />
          </div>
        </div>
      </SlippedCard>
      {tasks > 0 && (
        <>
          <svg aria-hidden="true" className={tasksStyles} viewBox="0 0 300 46">
            {taskBlocks.slice(0, tasks).map((block) => (
              <PictureBlock {...block} border={2} height={14} key={block.y} radius={5} tone="sky" />
            ))}
          </svg>
          <p className={countStyles}>
            {tasks} {tasks === 1 ? 'task' : 'tasks'} under way
          </p>
        </>
      )}
    </section>
  );
}
