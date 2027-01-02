import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { buildWordDiff } from './build-word-diff.ts';

export interface WordDiffProps {
  readonly before: string;
  readonly after: string;
}

// The words that changed between 2 texts: added words marked as inserted, removed ones as deleted.
export function WordDiff(props: WordDiffProps): ReactNode {
  const parts = buildWordDiff(props.before, props.after);

  return parts.map((part, index) => <DiffRun key={index} kind={part.kind} text={part.text} />);
}

interface DiffRunProps {
  readonly kind: 'same' | 'added' | 'removed';
  readonly text: string;
}

function DiffRun(props: DiffRunProps): ReactNode {
  return match(props.kind)
    .with('same', () => props.text)
    .with('added', () => <ins className={css({ backgroundColor: 'bg.slip' })}>{props.text}</ins>)
    .with('removed', () => <del className={css({ color: 'text.muted' })}>{props.text}</del>)
    .exhaustive();
}
