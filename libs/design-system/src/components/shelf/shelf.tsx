import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { useId } from 'react';
import { Block } from '../block/block.tsx';
import { Ground } from '../ground/ground.tsx';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import type { Memory } from '../types.ts';

const shelfStyles = css({ width: 'full' });

// blocks wrap from the bottom up, so an upper row rests on a lower one
const listStyles = css({
  alignItems: 'flex-start',
  columnGap: '6',
  display: 'flex',
  flexWrap: 'wrap-reverse',
  paddingInline: '8',
});

const itemStyles = css({
  alignItems: 'flex-end',
  display: 'flex',
  height: '42',
  maxWidth: 'full',
  minWidth: '[0]',
});

// room for the open block's slip, so it does not touch the next one
const openStyles = css({ marginRight: '6' });

const foundStyles = css({
  _calm: { animation: '[none]' },
  animation: '[fall {durations.settle} {easings.spring}]',
});

const stubStyles = css({ height: '[12px]', width: '22' });
const nameStyles = css({ paddingLeft: '8', paddingTop: '12', textStyle: 'shelfName' });

export interface ShelfProps extends Omit<ComponentProps<'section'>, 'className' | 'style'> {
  readonly matchingIDs: readonly string[] | null;
  readonly memories: readonly Memory[];
  readonly name: string;
  readonly onOpen: (id: string) => void;
  readonly openID: string | null;
}

// One topic. Its children show under its name, such as the memory open from it.
export function Shelf(props: ShelfProps) {
  const { children, matchingIDs, memories, name, onOpen, openID, ...sectionProps } = props;
  const nameID = useId();

  // pinned first, so they stand on the ground
  const ordered = memories.toSorted(
    (first, second) => Number(second.isPinned) - Number(first.isPinned),
  );

  return (
    <section aria-labelledby={nameID} {...sectionProps} className={shelfStyles}>
      <ul className={listStyles}>
        {ordered.map((memory) =>
          matchingIDs !== null && !matchingIDs.includes(memory.id) ? (
            <li aria-hidden="true" className={itemStyles} key={memory.id}>
              <svg className={stubStyles} viewBox="0 0 22 12">
                <PictureBlock
                  border={2}
                  height={12}
                  radius={4}
                  tone="blank"
                  width={22}
                  x={0}
                  y={0}
                />
              </svg>
            </li>
          ) : (
            <li
              className={cx(
                itemStyles,
                memory.id === openID && openStyles,
                matchingIDs !== null && foundStyles,
              )}
              key={memory.id}
            >
              <Block
                isKept={memory.isPinned}
                isOpen={memory.id === openID}
                label={memory.title}
                onPress={() => onOpen(memory.id)}
                owner={memory.owner}
              />
            </li>
          ),
        )}
      </ul>
      <Ground />
      <h2 className={nameStyles} id={nameID}>
        {name}
      </h2>
      {children}
    </section>
  );
}
