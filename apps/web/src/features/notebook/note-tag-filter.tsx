import type { ReactNode } from 'react';
import { useId, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Icon } from '../../system/design/icon/icon.tsx';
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
    <div
      className={css({
        display: 'flex',
        gap: '1',
        flexWrap: 'wrap',
        alignItems: 'center',
        maxWidth: 'full',
        minWidth: '0',
        flex: '1 1 11rem',
      })}
    >
      {props.selected.map((tag, position) => (
        <button
          key={position}
          type="button"
          aria-label={`Remove ${tag}`}
          className={css({
            minHeight: '11',
            display: 'inline-flex',
            gap: '1',
            alignItems: 'center',
            paddingInline: '3',
            backgroundColor: 'bg.slip',
            borderRadius: 'round',
            cursor: 'pointer',
            textStyle: 'noteStrong',
            overflowWrap: 'anywhere',
          })}
          onClick={() => {
            input.current?.focus();
            setOpen(false);

            props.onChange(props.selected.filter((_, itemIndex) => itemIndex !== position));
          }}
        >
          {tag}
          <Icon name="close" size="17" />
        </button>
      ))}
      <div className={css({ position: 'relative', flex: '1 1 9rem', minWidth: '0' })}>
        <input
          ref={input}
          aria-label="Tags"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          aria-activedescendant={active === undefined ? undefined : `${id}-${index}`}
          autoComplete="off"
          placeholder="Add a tag"
          value={props.draft}
          enterKeyHint="done"
          className={css({
            minWidth: '0',
            width: 'full',
            minHeight: '11',
            borderRadius: 'round',
            backgroundColor: 'canvas',
            paddingInline: '4',
          })}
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
          <ul
            id={id}
            role="listbox"
            aria-label="Tags in these notes"
            className={css({
              position: 'absolute',
              zIndex: '5',
              top: 'calc(100% + 4px)',
              left: '0',
              width: 'full',
              listStyleType: 'none',
              borderRadius: 'panelField',
              borderWidth: 'block',
              borderColor: 'border.card',
              padding: '1',
              backgroundColor: 'bg.card',
              boxShadow: '3px 3px 0 {colors.bg.slip}',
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
                '&[aria-selected=true]': { backgroundColor: 'bright.sky', color: 'text.onBright' },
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
        ) : null}
      </div>
    </div>
  );
}
