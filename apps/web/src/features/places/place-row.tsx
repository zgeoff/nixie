import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { PLACE_SUBJECT_TYPE } from './constants.ts';
import { describePlaceError } from './describe-place-error.ts';
import { formatPlaceFacts } from './format-place-facts.ts';
import { PlaceNameForm } from './place-name-form.tsx';
import type { ListedPlace } from './types.ts';
import { usePlaceChange } from './use-place-change.ts';
import type { PlaceChange } from './use-place-change.ts';

export interface PlaceRowProps {
  readonly place: ListedPlace;

  // whether nixie would take no change now
  readonly isOff: boolean;

  // whether that is because the assistant acts in a browser
  readonly isPageClosed: boolean;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

// One place of the list. Your own places come from what nixie is connected to, so nothing here changes
// one.
export function PlaceRow(props: PlaceRowProps): ReactNode {
  const place = props.place;
  const text = place.place ?? "A place nixie can't read";

  return (
    <li aria-label={text} className={pageStyles.row}>
      <span>{place.name === null ? text : `${place.name} · ${text}`}</span>
      <span className={pageStyles.muted}>{formatPlaceFacts(place)}</span>
      {place.place === null ? (
        <span>Its record is damaged. It still counts until you remove it.</span>
      ) : null}
      {place.placeID === null ? null : <PlaceControls {...props} placeID={place.placeID} />}
    </li>
  );
}

interface PlaceControlsProps extends PlaceRowProps {
  readonly placeID: string;
}

type OpenPart = 'none' | 'name' | 'forget';

function PlaceControls(props: PlaceControlsProps): ReactNode {
  const place = props.place;
  const placeID = props.placeID;
  const queryClient = useQueryClient();
  const changing = usePlaceChange(place);
  const change = changing.change;
  const [open, setOpen] = useState<OpenPart>('none');
  const isOff = props.isOff || change.isPending;
  const isBlocked = place.level === 'blocked';
  const text = place.place;

  const close = (): void => {
    setOpen('none');
  };

  if (open === 'forget' && !props.isPageClosed) {
    return (
      <ForgetConfirmation
        label="Forget this place"
        onClosed={close}
        onForgotten={(mayLeaveQuotes) => {
          props.onForgotten(mayLeaveQuotes);
          void queryClient.invalidateQueries({ queryKey: buildOperationKey('places.list') });
        }}
        question={
          isBlocked
            ? 'Forget this place for good? nixie erases it and its name, and can reach the place again.'
            : 'Forget this place for good? nixie erases it and its name, and no longer knows the place.'
        }
        shownBy="places.list"
        subject={{ type: PLACE_SUBJECT_TYPE, id: placeID }}
      />
    );
  }

  return (
    <>
      {open === 'name' ? (
        <PlaceNameForm
          isOff={isOff}
          name={place.name}
          onClosed={close}
          onName={(name) => {
            change.mutate({ kind: 'rename', placeID, name }, { onSuccess: close });
          }}
        />
      ) : (
        <div className={pageStyles.actions}>
          {text === null ? null : (
            <>
              <button
                className={pageStyles.button}
                disabled={isOff}
                onClick={() => {
                  const next: PlaceChange = isBlocked
                    ? { kind: 'lift', placeID, becomes: 'known' }
                    : { kind: 'block', place: text };

                  change.mutate(next);
                }}
                type="button"
              >
                {isBlocked ? 'Mark known' : 'Block'}
              </button>
              <button
                className={pageStyles.button}
                disabled={isOff}
                onClick={() => {
                  setOpen('name');
                }}
                type="button"
              >
                {place.name === null ? 'Add a name' : 'Change name'}
              </button>
            </>
          )}
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              const next: PlaceChange = isBlocked
                ? { kind: 'lift', placeID, becomes: 'removed' }
                : { kind: 'remove', placeID };

              change.mutate(next);
            }}
            type="button"
          >
            Remove
          </button>
          <button
            className={pageStyles.button}
            disabled={isOff}
            onClick={() => {
              setOpen('forget');
            }}
            type="button"
          >
            Forget
          </button>
        </div>
      )}
      {changing.presses.map((press) => (
        <PressWait key={press.name} press={press} />
      ))}
      {change.isError ? (
        <p role="alert">{describePlaceError(formatLead(change.variables), change.error)}</p>
      ) : null}
    </>
  );
}

function formatLead(change: PlaceChange): string {
  return match(change)
    .with({ kind: 'block' }, () => 'The place was not blocked.')
    .with({ kind: 'lift', becomes: 'known' }, () => 'The place is still blocked.')
    .with({ kind: 'lift' }, () => 'The place was not removed, and is still blocked.')
    .with({ kind: 'remove' }, () => 'The place was not removed.')
    .with({ kind: 'rename' }, () => 'The name did not change.')
    .exhaustive();
}
