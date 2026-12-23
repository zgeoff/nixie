import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { PictureBlock } from '../picture-block/picture-block.tsx';

const keyStyles = css({
  _phone: { gap: '14' },
  display: 'flex',
  flexWrap: 'wrap',
  gap: '20',
});

const pairStyles = css({ alignItems: 'center', display: 'flex', gap: '8', textStyle: 'note' });
const blockStyles = css({ flexShrink: 0, height: '14', width: '20' });

const pairs = [
  { tone: 'raised', words: 'you told me' },
  { tone: 'sky', words: 'I worked it out' },
  { tone: 'yellow', words: 'always on my mind' },
] as const;

export type KeyProps = Omit<ComponentProps<'ul'>, 'children' | 'className' | 'style'>;

// what the colour of a memory's block says
export function Key(props: KeyProps) {
  return (
    <ul {...props} className={keyStyles}>
      {pairs.map((pair) => (
        <li className={pairStyles} key={pair.tone}>
          <svg aria-hidden="true" className={blockStyles} viewBox="0 0 20 14">
            <PictureBlock
              border={2}
              height={14}
              radius={4.48}
              tone={pair.tone}
              width={20}
              x={0}
              y={0}
            />
          </svg>
          {pair.words}
        </li>
      ))}
    </ul>
  );
}
