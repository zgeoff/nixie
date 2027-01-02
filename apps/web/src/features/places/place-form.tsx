import type { OutputOf } from '@heynixie/contract';
import { ErrorNote, FormDialog, TextField } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { NAME_LIMIT } from './constants.ts';
import { describePlaceError } from './describe-place-error.ts';
import { PlaceLevel } from './place-level.tsx';
import type { Level } from './place-level.tsx';

export interface PlaceFormProps {
  // whether the list is still catching up
  readonly isOff: boolean;

  // the list as nixie last answered it, so a place added again after a change is a new press
  readonly shown: unknown;
  readonly onClose: () => void;
}

interface PlaceDraft {
  readonly place: string;
  readonly level: Level;
  readonly name: string;
}

type Added = OutputOf<'places.block'> | OutputOf<'places.mark'>['marked'][number] | undefined;

// Adds a place to know or to block.
export function PlaceForm(props: PlaceFormProps): ReactNode {
  const queryClient = useQueryClient();
  const mark = usePress('places.mark', props.shown);
  const block = usePress('places.block', props.shown);
  const [place, setPlace] = useState('');
  const [level, setLevel] = useState<Level>('known');
  const [name, setName] = useState('');

  const add = useMutation({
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

  // The words about the last place go once you write the next one.
  const resetAnswer = () => {
    if (add.isSuccess || add.isError) {
      add.reset();
    }
  };

  return (
    <FormDialog
      cancelLabel="Close"
      canSubmit={!props.isOff && !add.isPending && place.trim() !== ''}
      hasChanges={level !== 'known'}
      heading="Add a place"
      isPending={add.isPending && mark.openSheet === null && block.openSheet === null}
      onClose={props.onClose}
      onSubmit={() => {
        add.mutate({ place: place.trim(), level, name: name.trim() });
      }}
      status={
        <>
          <PressWait press={mark} />
          <PressWait press={block} />
          {add.isSuccess ? <p role="status">{formatAdded(add.variables, add.data)}</p> : null}
          {add.isError ? (
            <ErrorNote>{describePlaceError('The place was not added.', add.error)}</ErrorNote>
          ) : null}
        </>
      }
      submitLabel={add.isPending ? 'Adding…' : 'Add place'}
    >
      <TextField
        label="Site, email address or phone number"
        data-dialog-focus=""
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
          resetAnswer();
          setPlace(event.target.value);
        }}
        placeholder="example.org or sam@example.org"
        spellCheck={false}
        value={place}
      />
      <TextField
        label="Name (optional)"
        disabled={add.isPending}
        placeholder="Garden forum"
        autoComplete="off"
        maxLength={NAME_LIMIT}
        onChange={(event) => {
          resetAnswer();
          setName(event.target.value);
        }}
        value={name}
      />
      <PlaceLevel
        isDisabled={add.isPending}
        onChange={(next) => {
          resetAnswer();
          setLevel(next);
        }}
        value={level}
      />
    </FormDialog>
  );
}

function formatAdded(draft: PlaceDraft, added: Added): string {
  if (added === undefined) {
    return 'Check the list to see whether this place was added.';
  }

  if (added.isNew) {
    return `Added “${draft.place}” as ${draft.level}.`;
  }

  if (added.placeID === null) {
    return `“${draft.place}” is one of your own places, so nothing changed.`;
  }

  return draft.level === 'known'
    ? `“${draft.place}” was on the list already, so nothing changed.`
    : `“${draft.place}” was on the list already. It's blocked, and its name stays as it was.`;
}
