import type { InputOf } from '@heynixie/contract';
import {
  FieldGrid,
  Inline,
  Notice,
  Pressable,
  Stack,
  TextArea,
  TextField,
} from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { applyMemoryEdit } from './apply-memory-edit.ts';
import { buildCarriedDraft } from './build-carried-draft.ts';
import { buildMemoryEdit, toMemoryDraft } from './build-memory-edit.ts';
import { MAX_GIST_LENGTH, MAX_TOPIC_LENGTH } from './constants.ts';
import { cutText } from './cut-text.ts';
import type { MemoryItem } from './types.ts';
import { useRefreshMemory } from './use-refresh-memory.ts';

export interface MemoryEditFormProps {
  // the item as the page shows it now
  readonly item: MemoryItem;
}

// The item's own words and labels, to type over.
export function MemoryEditForm(props: MemoryEditFormProps): ReactNode {
  const [item, setItem] = useState(props.item);
  const [draft, setDraft] = useState(() => toMemoryDraft(props.item));
  const isCatchingUp = useCatchingUp('memory.recall');
  const refresh = useRefreshMemory();
  const press = usePress('memory.edit', item);
  const edit = buildMemoryEdit(item, draft);

  const save = useMutation({
    mutationFn: (change: InputOf<'memory.edit'>) => runForValue(press, change),
    onSuccess: (saved, change) => {
      // what you type from here on is a change of your own save
      setItem((held) =>
        held.version < saved.version ? applyMemoryEdit(held, change, saved.version) : held,
      );
    },
    onSettled: refresh,
  });

  // While a save is under way, a newer version can be its own.
  const isStale = !save.isPending && props.item.version > item.version;

  const readAgain = (): void => {
    setItem(props.item);
    setDraft(toMemoryDraft(props.item));
  };

  // A newer version replaces a form you haven't typed in, or one that already says the same. Your own
  // words stay otherwise, on the version you typed over.
  if (isStale && (edit === null || buildMemoryEdit(props.item, draft) === null)) {
    readAgain();
  }

  // nixie can save other words than yours, such as a topic in the spelling that other items have.
  if (
    props.item !== item &&
    props.item.version === item.version &&
    buildMemoryEdit(props.item, toMemoryDraft(item)) !== null
  ) {
    setItem(props.item);
    setDraft(buildCarriedDraft(draft, toMemoryDraft(item), toMemoryDraft(props.item)));
  }

  const isBlocked =
    isStale || edit === null || draft.text.trim() === '' || isCatchingUp || save.isPending;

  return (
    <form
      aria-label="Edit memory"
      onSubmit={(event) => {
        event.preventDefault();

        if (!isBlocked && edit !== null) {
          // the form shows the words as they go out, without spaces at their ends
          setDraft(toMemoryDraft(applyMemoryEdit(item, edit, item.version)));

          save.mutate(edit);
        }
      }}
    >
      <Stack>
        <TextArea
          error={
            draft.text.trim() === '' ? 'Enter the words you want nixie to remember.' : undefined
          }
          growsWithContent
          hint={item.text === draft.text ? null : <del>{item.text}</del>}
          label="What nixie remembers"
          onChange={(event) => {
            setDraft({ ...draft, text: event.target.value });
          }}
          placeholder="Sow the basil indoors in early spring."
          rows={2}
          value={draft.text}
        />
        <FieldGrid>
          <TextField
            label="In one line"
            onChange={(event) => {
              setDraft({ ...draft, gist: cutText(event.target, MAX_GIST_LENGTH) });
            }}
            placeholder="When to sow basil"
            value={draft.gist}
          />
          <TextField
            label="Topic"
            onChange={(event) => {
              setDraft({ ...draft, topic: cutText(event.target, MAX_TOPIC_LENGTH) });
            }}
            placeholder="Garden/Herbs"
            value={draft.topic}
          />
        </FieldGrid>
        <TextArea
          growsWithContent
          label="Phrases that bring it up, one on each line"
          onChange={(event) => {
            setDraft({ ...draft, triggers: event.target.value });
          }}
          placeholder={'planting herbs\nstarting seeds'}
          rows={2}
          value={draft.triggers}
        />
        <TextField
          hint={`Use your device’s time zone (${new Intl.DateTimeFormat().resolvedOptions().timeZone}).`}
          label="True until (leave it empty for no end)"
          onChange={(event) => {
            setDraft({ ...draft, until: event.target.value });
          }}
          type="datetime-local"
          value={draft.until}
        />
        {isStale ? (
          <div role="status">
            <Notice
              action={
                <Pressable
                  kind="plain"
                  label="Drop my words and show it"
                  onClick={readAgain}
                  size="small"
                />
              }
              tone="yellow"
            >
              This item changed since you began, so nixie won’t save over it.
            </Notice>
          </div>
        ) : null}
        {edit === null && !save.isPending ? null : (
          <Inline>
            <Pressable disabled={isBlocked} kind="sky" label="Save" size="medium" type="submit" />
            {!isStale && edit !== null ? (
              <Pressable
                disabled={save.isPending}
                kind="plain"
                label="Discard changes"
                onClick={() => {
                  setDraft(toMemoryDraft(item));

                  save.reset();
                }}
                size="medium"
              />
            ) : null}
          </Inline>
        )}
        <PressWait press={press} />
        <PressError error={save.error}>Your change was not saved.</PressError>
      </Stack>
    </form>
  );
}
