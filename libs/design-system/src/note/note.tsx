import type { ComponentProps, ReactNode } from 'react';
import { css } from '../styled-system/css';

type NoteProps = Omit<ComponentProps<'p'>, 'className' | 'style'>;

// A quiet line beside what it is about, such as when a thing happened.
export function Note(props: NoteProps): ReactNode {
  return (
    <p
      {...props}
      className={css({ color: 'text.muted', overflowWrap: 'anywhere', textStyle: 'note' })}
    />
  );
}
