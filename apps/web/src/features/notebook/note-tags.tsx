import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

interface NoteTagsProps {
  readonly tags: readonly string[];
}

export function NoteTags(props: NoteTagsProps): ReactNode {
  return props.tags.length === 0 ? null : (
    <div
      aria-label="Tags"
      role="group"
      className={css({
        display: 'flex',
        gap: '1.5',
        flexWrap: 'wrap',
        textStyle: 'note',
        '& span': {
          paddingInline: '2.5',
          paddingBlock: '1',
          borderRadius: 'round',
          backgroundColor: 'bg.slip',
          overflowWrap: 'anywhere',
        },
      })}
    >
      {props.tags.map((tag) => (
        <span key={tag}>{tag}</span>
      ))}
    </div>
  );
}
