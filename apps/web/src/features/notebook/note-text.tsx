import { Empty, Inline, Loading, Pressable, Section } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { ORPCError } from '@orpc/client';
import type { ReactNode } from 'react';
import { useLayoutEffect, useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { NoteBody } from './note-body.tsx';
import type { ReadNote } from './types.ts';

export interface NoteTextProps {
  readonly checkAccess: (version: number) => Promise<void>;
  readonly autoCompare: boolean;
  readonly note: ReadNote;
}

const diff = css({
  whiteSpace: 'pre-wrap',
  lineHeight: '1.65',
  '& ins': { backgroundColor: 'bg.slip', textDecoration: 'underline' },
  '& del': { color: 'text.muted', textDecoration: 'line-through' },
});

export function NoteText(props: NoteTextProps): ReactNode {
  const [isShown, setShown] = useState(false);
  const note = props.note;
  const [compare, setCompare] = useState(props.autoCompare);
  const hasPrevious = note.version > note.newestVersion - note.versionCount + 1;
  const showChanges = compare && hasPrevious;

  const whole = useVisitRead({
    operation: 'notebook.read',
    input: {
      noteID: note.noteID,
      version: note.version,
      part: 'all',
      includeChecked: true,
    },
    isEnabled: note.checkedCount > 0 && (isShown || showChanges),
  });

  const withChecked = !whole.isError && whole.data?.kind === 'note' ? whole.data.body : null;

  const previous = useVisitRead({
    operation: 'notebook.read',
    input: {
      noteID: note.noteID,
      version: Math.max(1, note.version - 1),
      part: 'all',
      includeChecked: true,
    },
    isEnabled: showChanges,
  });

  const lostAccess =
    whole.data === null ||
    previous.data === null ||
    isDenied(whole.error) ||
    isDenied(previous.error);

  const checkAccess = props.checkAccess;

  useLayoutEffect(() => {
    if (lostAccess) {
      void checkAccess(note.version);
    }
  }, [lostAccess, checkAccess, note.version]);

  const before = !previous.isError && previous.data?.kind === 'note' ? previous.data.body : null;
  const after = note.checkedCount > 0 ? withChecked : note.body;

  return (
    <>
      <NoteBody
        checked={note.checkedCount === 0 ? null : { isShown, onChange: setShown }}
        text={isShown ? (withChecked ?? note.body) : note.body}
      />
      {(isShown || showChanges) && note.checkedCount > 0 && whole.isPending ? (
        <Loading>Loading checked items…</Loading>
      ) : null}
      {isShown || showChanges ? (
        <ReadProblem read={whole}>The checked items did not load.</ReadProblem>
      ) : null}
      {hasPrevious ? (
        <Inline>
          <Pressable
            kind="plain"
            size="small"
            aria-expanded={showChanges}
            label={showChanges ? 'Hide changes' : `Compare with version ${note.version - 1}`}
            onClick={() => {
              setCompare(!compare);
            }}
          />
        </Inline>
      ) : null}
      {showChanges ? (
        <Section title="Changes since the version before">
          {previous.isPending ? <Loading>Loading the previous version…</Loading> : null}
          <ReadProblem read={previous}>The previous version did not load.</ReadProblem>
          {before !== null && before === after ? <Empty>The text is unchanged.</Empty> : null}
          {before !== null && after !== null && before !== after ? (
            <p className={diff}>
              <WordDiff after={after} before={before} />
            </p>
          ) : null}
        </Section>
      ) : null}
    </>
  );
}

function isDenied(error: unknown): boolean {
  if (error instanceof ActionFailureError) {
    return error.result.kind === 'denied' || error.result.kind === 'revoked';
  }

  return (
    error instanceof ORPCError &&
    (error.code === 'UNAUTHORIZED' ||
      error.code === 'FORBIDDEN' ||
      error.code === 'SESSION_LOCKED' ||
      error.code === 'NOT_FOUND')
  );
}
