import { ORPCError } from '@orpc/client';
import type { ReactNode } from 'react';
import { useLayoutEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
        <p role="status">Loading checked items…</p>
      ) : null}
      {(isShown || showChanges) && (whole.isError || whole.data === null) ? (
        <p role="alert">
          The checked items did not load. {whole.isError ? describeRequestError(whole.error) : null}{' '}
          <Pressable
            label="Retry checked items"
            kind="plain"
            size="small"
            onClick={() => {
              void whole.refetch();
            }}
          />
        </p>
      ) : null}
      {hasPrevious ? (
        <div className={pageStyles.actions}>
          <Pressable
            kind="plain"
            size="small"
            aria-expanded={showChanges}
            label={showChanges ? 'Hide changes' : `Compare with version ${note.version - 1}`}
            onClick={() => {
              setCompare(!compare);
            }}
          />
        </div>
      ) : null}
      {showChanges ? (
        <section aria-label="Changes since the version before" className={pageStyles.stack}>
          <h2 className={pageStyles.subheading}>Changes since the version before</h2>
          {previous.isPending ? <p role="status">Loading the previous version…</p> : null}
          {previous.isError || previous.data === null ? (
            <p role="alert">
              The previous version did not load.{' '}
              {previous.isError ? describeRequestError(previous.error) : null}{' '}
              <Pressable
                kind="plain"
                size="small"
                label="Retry comparison"
                onClick={() => {
                  void previous.refetch();
                }}
              />
            </p>
          ) : null}
          {before !== null && before === after ? <p>The text is unchanged.</p> : null}
          {before !== null && after !== null && before !== after ? (
            <p className={diff}>
              <WordDiff after={after} before={before} />
            </p>
          ) : null}
        </section>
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
