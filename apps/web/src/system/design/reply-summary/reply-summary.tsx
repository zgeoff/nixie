import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { PictureBlock } from '../picture-block/picture-block.tsx';

const summaryStyles = css({
  alignItems: 'flex-end',
  display: 'flex',
  gap: '10px',
  paddingTop: '2px',
});

const pictureStyles = css({ flexShrink: 0, height: '16px', overflow: 'visible' });
const wordsStyles = css({ textStyle: 'replySummary' });

type ReplySummaryItem = 'action' | 'failed' | 'file' | 'context';

const slots = [
  { height: 13, radius: 4.16, width: 15, x: 3, y: 2 },
  { height: 10, radius: 3.2, width: 15, x: 18, y: 5 },
  { height: 11, radius: 3.52, width: 11, x: 33, y: 4 },
];

const groundWidths = [0, 21, 36, 51];

interface ReplySummaryProps extends Omit<
  ComponentProps<'span'>,
  'children' | 'className' | 'style'
> {
  readonly items: readonly ReplySummaryItem[];
  readonly words: string;
}

// what went into a reply: a picture of up to three things, and the words that count them
export function ReplySummary(props: ReplySummaryProps) {
  const { items, words, ...spanProps } = props;

  const shown = slots.flatMap((slot, index) => {
    const item = items[index];

    return item === undefined ? [] : [{ item, slot }];
  });

  const groundWidth = groundWidths[shown.length] ?? 0;

  return (
    <span {...spanProps} className={summaryStyles}>
      {groundWidth === 0 ? null : (
        <svg
          aria-hidden="true"
          className={pictureStyles}
          viewBox={`0 0 ${groundWidth} 16`}
          width={groundWidth}
        >
          {shown.map((entry) => (
            <PictureBlock
              border={1.75}
              dark={{ height: entry.slot.height - 1, width: entry.slot.width - 2 }}
              height={entry.slot.height}
              key={entry.slot.x}
              radius={entry.slot.radius}
              tone={pickTone(entry.item)}
              width={entry.slot.width}
              x={entry.slot.x}
              y={entry.slot.y}
            />
          ))}
          <PictureBlock height={2} radius={1} tone="ground" width={groundWidth} x={0} y={14} />
        </svg>
      )}
      <span className={wordsStyles}>{words}</span>
    </span>
  );
}

function pickTone(item: ReplySummaryItem) {
  return match(item)
    .with('action', () => 'sky' as const)
    .with('file', () => 'blank' as const)
    .with('failed', () => 'pink' as const)
    .with('context', () => 'yellow' as const)
    .exhaustive();
}
