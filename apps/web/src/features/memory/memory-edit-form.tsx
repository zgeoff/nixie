import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildMemoryEdit, toMemoryDraft } from './build-memory-edit.ts';
import { MAX_GIST_LENGTH, MAX_TOPIC_LENGTH } from './constants.ts';
import { cutText } from './cut-text.ts';
import type { MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryEditFormProps {
  // the item as the page shows it now
  readonly item: MemoryItem;
}

const field = css({
  display: 'grid',
  fontSize: 'sm',
  gap: '1',
  '& input, & textarea': {
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    fontSize: 'md',
    padding: '2',
    width: 'full',
  },
});

// The item's own words and labels, to type over.
export function MemoryEditForm(props: MemoryEditFormProps): ReactNode {
  const [item, setItem] = useState(props.item);
  const [draft, setDraft] = useState(() => toMemoryDraft(props.item));
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const press = usePress('memory.edit', item);
  const edit = buildMemoryEdit(item, draft);
  const isStale = props.item.version !== item.version;

  const readAgain = (): void => {
    setItem(props.item);
    setDraft(toMemoryDraft(props.item));
  };

  // A newer version replaces a form you haven't typed in, or one that already says the same. Your own
  // words stay otherwise, on the version you typed over.
  if (isStale && (edit === null || buildMemoryEdit(props.item, draft) === null)) {
    readAgain();
  }

  const save = useMutation({
    mutationFn: async () => {
      if (edit !== null) {
        await runOperation(press, edit);
      }
    },
    onSettled: refresh,
  });

  return (
    <form
      aria-label="Correct this item"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label className={field}>
        What nixie remembers
        <textarea
          onChange={(event) => {
            setDraft({ ...draft, text: event.target.value });
          }}
          rows={4}
          value={draft.text}
        />
      </label>
      <label className={field}>
        In one line
        <input
          onChange={(event) => {
            const options = { before: draft.gist, limit: MAX_GIST_LENGTH };

            setDraft({ ...draft, gist: cutText(event.target.value, options) });
          }}
          value={draft.gist}
        />
      </label>
      <label className={field}>
        Topic
        <input
          onChange={(event) => {
            const options = { before: draft.topic, limit: MAX_TOPIC_LENGTH };

            setDraft({ ...draft, topic: cutText(event.target.value, options) });
          }}
          value={draft.topic}
        />
      </label>
      <label className={field}>
        Phrases that bring it up, one on each line
        <textarea
          onChange={(event) => {
            setDraft({ ...draft, triggers: event.target.value });
          }}
          rows={2}
          value={draft.triggers}
        />
      </label>
      <label className={field}>
        True until (leave it empty for no end)
        <input
          onChange={(event) => {
            setDraft({ ...draft, until: event.target.value });
          }}
          type="datetime-local"
          value={draft.until}
        />
      </label>
      {isStale ? (
        <p role="status">
          This item changed since you began, so nixie won't save over it.{' '}
          <button className={pageStyles.link} onClick={readAgain} type="button">
            Drop my words and show it
          </button>
        </p>
      ) : null}
      <button
        className={pageStyles.button}
        disabled={
          isStale || edit === null || draft.text.trim() === '' || isCatchingUp || save.isPending
        }
        type="submit"
      >
        Save
      </button>
      <PressWait press={press} />
      {save.isError ? (
        <p role="alert">{describePressError('Your change was not saved.', save.error)}</p>
      ) : null}
    </form>
  );
}
