import type { ReactNode } from 'react';
import { useState } from 'react';
import { Composer } from '../composer.tsx';
import type { ComposerProps } from '../composer.tsx';
import { EMPTY_DRAFT } from '../constants.ts';

export type StatefulComposerProps = Omit<ComposerProps, 'draft' | 'onDraftChange'>;

// The composer with a draft of its own, as the page keeps one.
export function StatefulComposer(props: StatefulComposerProps): ReactNode {
  const [draft, setDraft] = useState(EMPTY_DRAFT);

  return <Composer {...props} draft={draft} onDraftChange={setDraft} />;
}
