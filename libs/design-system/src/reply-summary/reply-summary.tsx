import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import { css, cx } from '../styled-system/css';

const buttonStyles = css({
  _after: {
    borderBlockStartWidth: '1.5px',
    borderInlineEndWidth: '1.5px',
    content: '""',
    flexShrink: 0,
    height: '7px',
    transform: 'rotate(45deg)',
    width: '7px',
  },
  _expanded: { color: 'text', textDecorationLine: 'underline', textUnderlineOffset: '4px' },
  _hoverable: { _hover: { color: 'text', textDecorationLine: 'underline' } },
  alignItems: 'center',
  color: 'text.muted',
  cursor: 'pointer',
  display: 'inline-flex',
  gap: '2',
  maxWidth: 'full',
  minHeight: { base: '32px', _touch: '44px' },
  minWidth: '0',
  textAlign: 'start',
  userSelect: 'none',
});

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
  ComponentProps<'button'>,
  'children' | 'className' | 'style' | 'type'
> {
  readonly items: readonly ReplySummaryItem[];
  readonly words: string;
}

// What went into a reply: a picture of up to three things, and the words that count them. Press it for
// the details.
export function ReplySummary(props: ReplySummaryProps) {
  const { items, words, ...buttonProps } = props;

  const shown = slots.flatMap((slot, index) => {
    const item = items[index];

    return item === undefined ? [] : [{ item, slot }];
  });

  const groundWidth = groundWidths[shown.length] ?? 0;

  return (
    <button {...buttonProps} className={cx(buttonStyles, focusRingStyles)} type="button">
      <span className={summaryStyles}>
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
    </button>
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
