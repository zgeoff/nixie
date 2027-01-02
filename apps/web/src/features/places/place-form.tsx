import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { NAME_LIMIT } from './constants.ts';
import { describePlaceError } from './describe-place-error.ts';

export const ADD_PLACE_KEY = ['places', 'add'] as const;

export interface PlaceFormProps {
  // whether the list is still catching up
  readonly isOff: boolean;

  // the list as nixie last answered it, so a place added again after a change is a new press
  readonly shown: unknown;
  readonly onClose: () => void;
}

type Level = 'known' | 'blocked';

interface PlaceDraft {
  readonly place: string;
  readonly level: Level;
  readonly name: string;
}

const LEVELS = [
  { level: 'known', label: 'Known' },
  { level: 'blocked', label: 'Blocked' },
] as const;

const form = css({
  alignItems: 'flex-end',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  padding: { base: '14px', md: '20px' },
});

const field = css({ flex: '1', minWidth: 'min(12rem,100%)' });
const wide = css({ flexBasis: 'full', minWidth: '0' });
const levels = css({ display: 'flex', gap: '3', minHeight: '11', flexWrap: 'wrap' });

type Added = OutputOf<'places.block'> | OutputOf<'places.mark'>['marked'][number] | undefined;

// Adds a place to know or to block.
export function PlaceForm(props: PlaceFormProps): ReactNode {
  const queryClient = useQueryClient();
  const mark = usePress('places.mark', props.shown);
  const block = usePress('places.block', props.shown);
  const [place, setPlace] = useState('');
  const [level, setLevel] = useState<Level>('known');
  const [name, setName] = useState('');
  const destination = useRef<HTMLInputElement>(null);

  useEffect(() => {
    destination.current?.focus();
  }, []);

  const add = useMutation({
    mutationKey: ADD_PLACE_KEY,
    mutationFn: async (draft: PlaceDraft): Promise<Added> => {
      const input = {
        place: draft.place,
        ...(draft.name === '' ? {} : { name: draft.name }),
      };

      if (draft.level === 'blocked') {
        return runForValue(block, input);
      }

      const added = await runForValue(mark, { places: [input] });

      return added.marked[0];
    },
    onSuccess: () => {
      setPlace('');
      setName('');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('places.list') }),
  });

  return (
    <SlippedCard variant="panel">
      <form
        aria-label="Add a place"
        className={form}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !add.isPending && !event.nativeEvent.isComposing) {
            event.preventDefault();
            props.onClose();
          }
        }}
        onSubmit={(event) => {
          event.preventDefault();

          if (!props.isOff && !add.isPending && place.trim() !== '') {
            add.mutate({ place: place.trim(), level, name: name.trim() });
          }
        }}
      >
        <div className={wide}>
          <TextField
            label="Site, email address or phone number"
            ref={destination}
            disabled={add.isPending}
            hint={
              <>
                {level === 'known'
                  ? 'Use *.example.org for the site and all its subdomains.'
                  : 'Blocking example.org also blocks its subdomains. Public suffixes are an exception.'}{' '}
                Use @example.org for every address at that domain or @*.example.org to include
                subdomains. For a phone number, include the country code.
              </>
            }
            autoCapitalize="none"
            autoComplete="off"
            onChange={(event) => {
              setPlace(event.target.value);
            }}
            placeholder="example.org or sam@example.org"
            spellCheck={false}
            value={place}
          />
        </div>
        <div className={field}>
          <TextField
            label="Name (optional)"
            disabled={add.isPending}
            placeholder="Garden forum"
            autoComplete="off"
            maxLength={NAME_LIMIT}
            onChange={(event) => {
              setName(event.target.value);
            }}
            value={name}
          />
        </div>
        <div aria-label="Level" className={levels} role="radiogroup">
          {LEVELS.map((choice) => (
            <label className={pageStyles.check} key={choice.level}>
              <input
                disabled={add.isPending}
                checked={level === choice.level}
                name="place-level"
                onChange={() => {
                  setLevel(choice.level);
                }}
                type="radio"
              />
              {choice.label}
            </label>
          ))}
        </div>
        <Pressable
          label={add.isPending ? 'Adding…' : 'Add place'}
          kind={level === 'blocked' ? 'pink' : 'sky'}
          size="medium"
          disabled={props.isOff || add.isPending || place.trim() === ''}
          type="submit"
        />
        <PressWait press={mark} />
        <PressWait press={block} />
        {add.isSuccess ? <p role="status">{formatAdded(add.variables, add.data)}</p> : null}
        {add.isError ? (
          <p role="alert">{describePlaceError('The place was not added.', add.error)}</p>
        ) : null}
      </form>
    </SlippedCard>
  );
}

function formatAdded(draft: PlaceDraft, added: Added): string {
  if (added?.isNew === true) {
    return `Added “${draft.place}” as ${draft.level}.`;
  }

  if (added?.placeID === null) {
    return `“${draft.place}” is one of your own places, so nothing changed.`;
  }

  return draft.level === 'known'
    ? `“${draft.place}” was on the list already, so nothing changed.`
    : `“${draft.place}” was on the list already. It's blocked, and its name stays as it was.`;
}
