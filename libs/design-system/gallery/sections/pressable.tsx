import { useState } from 'react';
import { css } from '../../src/css.ts';
import { Pressable } from '../../src/index.ts';

const kinds = ['sky', 'pink', 'plain', 'quiet'] as const;
const sizes = ['large', 'medium', 'small'] as const;
const rows = css({ display: 'flex', flexDirection: 'column', gap: '4' });
const row = css({ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '3' });

export default function PressableSection() {
  const [isPinned, setIsPinned] = useState(true);

  const pin = {
    'aria-label': 'Pin the seed list',
    'aria-pressed': isPinned,
    icon: 'pin',
    onClick: () => {
      setIsPinned(!isPinned);
    },
    shape: 'round',
  } as const;

  return (
    <div className={rows}>
      {sizes.map((size) => (
        <div className={row} key={size}>
          {kinds.map((kind) => (
            <Pressable key={kind} kind={kind} label="Water" size={size} />
          ))}
          {kinds.map((kind) => (
            <Pressable
              aria-label={`Add a ${kind} one`}
              icon="add"
              key={kind}
              kind={kind}
              shape="round"
              size={size}
            />
          ))}
        </div>
      ))}
      <div className={row}>
        <Pressable {...pin} kind="quiet" size="small" />
        <Pressable {...pin} kind="plain" size="small" />
        <Pressable
          aria-pressed={isPinned}
          kind="plain"
          label="Show the beds"
          onClick={() => {
            setIsPinned(!isPinned);
          }}
          size="medium"
        />
        {kinds.map((kind) => (
          <Pressable disabled key={kind} kind={kind} label="Off" size="medium" />
        ))}
      </div>
    </div>
  );
}
