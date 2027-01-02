import { Inline, Pressable, SlippedCard, TextField } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useId, useRef, useState } from 'react';
import { parseNoteTags } from './parse-note-tags.ts';

interface NoteTagFilterProps {
  readonly draft: string;
  readonly selected: readonly string[];
  readonly suggestions: readonly string[];
  readonly onDraft: (text: string) => void;
  readonly onChange: (tags: readonly string[]) => void;
}

export function NoteTagFilter(props: NoteTagFilterProps): ReactNode {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);

  const held = new Set(props.selected.map((word) => word.toLowerCase()));

  const words = props.draft.trim().toLowerCase();

  const choices = props.suggestions
    .filter(
      (tag) =>
        !tag.includes(',') && !held.has(tag.toLowerCase()) && tag.toLowerCase().includes(words),
    )
    .slice(0, 6);

  const shown = open && choices.length > 0;
  const active = shown ? choices[index] : undefined;

  const addTag = (value: string) => {
    const additions = parseNoteTags(value).filter((tag) => !held.has(tag.toLowerCase()));

    if (additions.length === 0) {
      props.onDraft('');
    } else {
      props.onChange([...props.selected, ...new Set(additions)]);
    }

    setIndex(-1);
    setOpen(false);
  };

  return (
    <Inline gap="tight">
      {props.selected.map((tag, position) => (
        <Pressable
          aria-label={`Remove ${tag}`}
          icon="close"
          key={position}
          kind="plain"
          label={tag}
          onClick={() => {
            input.current?.focus();
            setOpen(false);

            props.onChange(props.selected.filter((_, itemIndex) => itemIndex !== position));
          }}
          size="small"
        />
      ))}
      <div className={css({ position: 'relative', flex: '1 1 9rem', minWidth: '0' })}>
        <TextField
          ref={input}
          label="Tags"
          labelPlacement="hidden"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          aria-activedescendant={active === undefined ? undefined : `${id}-${index}`}
          autoComplete="off"
          placeholder="Add a tag"
          value={props.draft}
          enterKeyHint="done"
          onFocus={() => {
            setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            setIndex(-1);
          }}
          onChange={(event) => {
            props.onDraft(event.currentTarget.value);

            setIndex(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return;
            }

            if (event.key === 'Enter') {
              event.preventDefault();

              addTag(active ?? props.draft);
            } else if (event.key === 'Escape') {
              setOpen(false);
              setIndex(-1);

              props.onDraft('');
            } else if (
              choices.length > 0 &&
              (event.key === 'ArrowDown' || event.key === 'ArrowUp')
            ) {
              event.preventDefault();

              setOpen(true);

              const step = event.key === 'ArrowDown' ? 1 : -1;
              const start = index === -1 && step < 0 ? 0 : index;

              setIndex((start + step + choices.length) % choices.length);
            }
          }}
        />
        {shown ? (
          <div
            className={css({
              position: 'absolute',
              zIndex: '5',
              top: 'calc(100% + 4px)',
              left: '0',
              width: 'full',
            })}
          >
            <SlippedCard variant="panel">
              <ul
                id={id}
                role="listbox"
                aria-label="Tags in these notes"
                className={css({
                  listStyleType: 'none',
                  padding: '1',
                  '& li': {
                    textStyle: 'noteStrong',
                    paddingInline: '3',
                    display: 'flex',
                    alignItems: 'center',
                    minHeight: '11',
                    cursor: 'pointer',
                    overflowWrap: 'anywhere',
                    borderRadius: 'panelField',
                    _hover: { backgroundColor: 'bg.slip' },
                    '&[aria-selected=true]': {
                      backgroundColor: 'bright.sky',
                      color: 'text.onBright',
                    },
                  },
                })}
              >
                {choices.map((tag, itemIndex) => (
                  <li
                    key={tag}
                    role="option"
                    id={`${id}-${itemIndex}`}
                    aria-selected={itemIndex === index}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      addTag(tag);
                    }}
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            </SlippedCard>
          </div>
        ) : null}
      </div>
    </Inline>
  );
}
