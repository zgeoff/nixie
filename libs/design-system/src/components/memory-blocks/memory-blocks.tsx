import { css, cva } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Ground } from '../ground/ground.tsx';
import { MemoryBlock } from '../memory-block/memory-block.tsx';
import { arrangeBlocks } from './arrange-blocks.ts';

const rootStyles = css({ position: 'relative', width: 'full' });
const rowsStyles = css({ display: 'flex', flexDirection: 'column', gap: '4' });

const rowStyles = cva({
  base: { display: 'flex', gap: '4' },
  variants: {
    isUpper: { false: {}, true: { _phone: { paddingLeft: '12' }, paddingLeft: '22' } },
  },
});

const itemStyles = css({ display: 'flex', minWidth: '[0]' });

const roomStyles = css({
  _phone: { height: '44' },
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  flexShrink: 0,
  height: '46',
  justifyContent: 'center',
  marginLeft: '4',
  position: 'relative',
  textStyle: 'listDetail',
  width: '[140px]',
});

const roomLineStyles = css({
  fill: '[none]',
  height: 'full',
  inset: '0',
  position: 'absolute',
  stroke: 'border.slip',
  strokeDasharray: '[7 6]',
  strokeLinecap: 'round',
  strokeWidth: '[2px]',
  width: 'full',
});

// unseen copies of the words, each as wide as its block would be with room to spare
const measureStyles = css({
  height: '[0]',
  left: '0',
  overflow: 'hidden',
  position: 'absolute',
  top: '0',
  visibility: 'hidden',
  width: 'full',
});

const measureRowStyles = css({ display: 'flex', width: '[max-content]' });

const measuredStyles = css({
  _phone: { paddingInline: '14', textStyle: 'memoryBlockPhone' },
  paddingInline: '[17px]',
  textStyle: 'memoryBlock',
  whiteSpace: 'nowrap',
});

interface NamedMemory {
  readonly id: string;
  readonly name: string;
}

export interface MemoryBlocksProps extends Omit<
  ComponentProps<'div'>,
  'children' | 'className' | 'ref' | 'style'
> {
  readonly maxRows: number;
  readonly memories: readonly NamedMemory[];
  readonly onOpen: (id: string) => void;

  // adds a last block that says how many did not fit
  readonly onSeeAll?: () => void;

  // how many more there is room for, shown as an empty place
  readonly roomLeft?: number;
}

// room for a gap of 8 beside the empty place, 4 of it its own margin
const ROOM_WIDTH = 144;
const MORE_WIDTH = 110;
const GAP = 4;
const PHONE_INDENT = 12;
const INDENT = 22;
const PHONE_WIDTH = 599;

// The few memories nixie reads before every reply, as blocks that stand on a line
export function MemoryBlocks(props: MemoryBlocksProps) {
  const { maxRows, memories, onOpen, onSeeAll, roomLeft, ...divProps } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState({ availableWidth: 0, widths: memories.map(() => 0) });

  useLayoutEffect(() => {
    const root = rootRef.current;
    const measure = measureRef.current;

    const readWidths = () => {
      const copies = [...(measure?.children ?? [])];

      setMeasured({
        availableWidth: root?.offsetWidth ?? 0,
        widths: copies.map((copy) => copy.getBoundingClientRect().width),
      });
    };

    // the words change width when their font arrives
    const observer = new ResizeObserver(readWidths);

    if (root !== null && measure !== null) {
      readWidths();

      observer.observe(root);
      observer.observe(measure);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  // everything counts as fitting until there is a width to fit it in
  const availableWidth =
    measured.availableWidth === 0 ? Number.POSITIVE_INFINITY : measured.availableWidth;

  const arranged = arrangeBlocks({
    availableWidth,
    gap: GAP,
    indent: availableWidth > PHONE_WIDTH ? INDENT : PHONE_INDENT,
    maxRows,
    moreWidth: onSeeAll === undefined ? 0 : MORE_WIDTH,
    roomWidth: roomLeft === undefined ? 0 : ROOM_WIDTH,
    widths: measured.widths,
  });

  // the top row first, so Tab goes the way the eye does
  const rows = arranged.rows.toReversed().map((places) => ({
    key: places.join(' '),
    memories: memories.filter((_, place) => places.includes(place)),
  }));

  return (
    <div {...divProps} className={rootStyles} ref={rootRef}>
      <div aria-hidden="true" className={measureStyles}>
        <div className={measureRowStyles} ref={measureRef}>
          {memories.map((memory) => (
            <span className={measuredStyles} key={memory.id}>
              {memory.name}
            </span>
          ))}
        </div>
      </div>
      <div className={rowsStyles}>
        {rows.map((row, index) => (
          <ul className={rowStyles({ isUpper: index < rows.length - 1 })} key={row.key}>
            {row.memories.map((memory) => (
              <li className={itemStyles} key={memory.id}>
                <MemoryBlock
                  label={memory.name}
                  onClick={() => {
                    onOpen(memory.id);
                  }}
                />
              </li>
            ))}
            {index === 0 && onSeeAll !== undefined && arranged.hiddenCount > 0 && (
              <li className={itemStyles}>
                <MemoryBlock label={`${arranged.hiddenCount} more`} onClick={onSeeAll} />
              </li>
            )}
            {index === 0 && roomLeft !== undefined && (
              <li className={roomStyles}>
                <svg aria-hidden="true" className={roomLineStyles}>
                  <rect height="44" rx="12" width="138" x="1" y="1" />
                </svg>
                Room for {roomLeft}
              </li>
            )}
          </ul>
        ))}
      </div>
      <Ground />
    </div>
  );
}
