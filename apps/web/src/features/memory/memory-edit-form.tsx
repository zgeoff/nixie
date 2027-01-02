import type { InputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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

const field = css({
  display: 'grid',
  fontSize: 'sm',
  gap: '1',
  '& input, & textarea:not([data-words])': {
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    fontSize: 'md',
    padding: '2',
    width: 'full',
  },
});

const fieldStyles = css({
  _focusVisible: { outline: '2px solid {colors.border.focus}', outlineOffset: '3px' },
  _phone: { paddingBlock: '13px', paddingInline: '13px', textStyle: 'panelFieldPhone' },
  backgroundColor: 'transparent',
  borderColor: 'transparent',
  _hover: { borderColor: 'border.slip' },
  borderRadius: 'panelField',
  borderStyle: 'solid',
  borderWidth: 'thin',
  _focus: { borderColor: 'border.focus' },
  color: 'text',
  display: 'block',
  fieldSizing: 'content',
  overflowWrap: 'anywhere',
  paddingBlock: '13.5px',
  paddingInline: '17px',
  resize: 'vertical',
  textStyle: 'panelField',
  width: 'full',
});

// the old words slide in under the new ones, and what is below moves with them
const oldStyles = css({
  '&[data-changed=true]': { gridTemplateRows: '1fr' },
  display: 'grid',
  gridTemplateRows: '0fr',
  marginTop: '-4',
  _calm: { transitionDuration: '0ms' },
  transitionDuration: 'open',
  transitionProperty: 'grid-template-rows',
  transitionTimingFunction: 'open',
});

const oldInsideStyles = css({ overflow: 'hidden' });

const oldWordsStyles = css({
  _phone: { fontSize: '15.5px', lineHeight: '22px', paddingInline: '14px' },
  color: 'text.muted',
  display: 'block',
  paddingInline: '18px',
  paddingTop: '12px',
  textDecorationLine: 'line-through',
  textDecorationThickness: '2px',
  textStyle: 'menuItem',
});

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
      className={css({
        display: 'grid',
        gap: '3',
        minWidth: '0',
        gridTemplateColumns: 'minmax(0,1fr)',
        '& :is(input,textarea):not(:hover,:focus,:placeholder-shown,[aria-invalid=true])': {
          backgroundColor: 'transparent',
          borderColor: 'transparent',
        },
        '& :is(input,textarea):hover': { borderColor: 'border.slip' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        if (!isBlocked && edit !== null) {
          // the form shows the words as they go out, without spaces at their ends
          setDraft(toMemoryDraft(applyMemoryEdit(item, edit, item.version)));

          save.mutate(edit);
        }
      }}
    >
      <label className={field}>
        What nixie remembers
        <textarea
          className={fieldStyles}
          aria-label="What nixie remembers"
          placeholder="Sow the basil indoors in early spring."
          data-words
          onChange={(event) => {
            setDraft({ ...draft, text: event.target.value });
          }}
          rows={2}
          value={draft.text}
        />
      </label>
      <div
        className={oldStyles}
        data-changed={item.text !== draft.text}
        aria-hidden={item.text === draft.text}
      >
        <div className={oldInsideStyles}>
          <del className={oldWordsStyles}>{item.text === draft.text ? null : item.text}</del>
        </div>
      </div>
      {draft.text.trim() === '' ? (
        <p role="alert">Enter the words you want nixie to remember.</p>
      ) : null}
      <div
        className={css({
          display: 'grid',
          gap: '3',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,15rem),1fr))',
        })}
      >
        <TextField
          label="In one line"
          placeholder="When to sow basil"
          onChange={(event) => {
            setDraft({ ...draft, gist: cutText(event.target, MAX_GIST_LENGTH) });
          }}
          value={draft.gist}
        />
        <TextField
          label="Topic"
          placeholder="Garden/Herbs"
          onChange={(event) => {
            setDraft({ ...draft, topic: cutText(event.target, MAX_TOPIC_LENGTH) });
          }}
          value={draft.topic}
        />
      </div>
      <label className={field}>
        Phrases that bring it up, one on each line
        <textarea
          onChange={(event) => {
            setDraft({ ...draft, triggers: event.target.value });
          }}
          rows={2}
          placeholder={'planting herbs\nstarting seeds'}
          value={draft.triggers}
        />
      </label>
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
        <p role="status">
          This item changed since you began, so nixie won't save over it.{' '}
          <button className={pageStyles.button} onClick={readAgain} type="button">
            Drop my words and show it
          </button>
        </p>
      ) : null}
      {edit === null && !save.isPending ? null : (
        <div className={pageStyles.actions}>
          <Pressable label="Save" kind="sky" size="medium" disabled={isBlocked} type="submit" />
          {!isStale && edit !== null ? (
            <Pressable
              kind="plain"
              size="small"
              label="Discard changes"
              disabled={save.isPending}
              onClick={() => {
                setDraft(toMemoryDraft(item));

                save.reset();
              }}
            />
          ) : null}
        </div>
      )}
      <PressWait press={press} />
      {save.isError ? (
        <p role="alert">{describePressError('Your change was not saved.', save.error)}</p>
      ) : null}
    </form>
  );
}
