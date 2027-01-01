import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
}

// One place of the list. Your own places come from what nixie is connected to, so nothing here changes
// one.
export function PlaceRow(props: PlaceRowProps): ReactNode {
  const place = props.place;
  const text = place.place ?? "A place nixie can't read";

  return (
    <li
      aria-label={text}
      className={css({
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '3',
        paddingBlock: '4',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        '& > :is(form, p)': { flexBasis: 'full' },
        '& :is(button, input)': { scrollMarginTop: '14rem' },
      })}
    >
      <div className={css({ display: 'grid', gap: '1', flex: '1 1 18rem', minWidth: '0' })}>
        <span className={css({ textStyle: 'panelTitle' })}>
          {place.name === null ? text : `${place.name} · ${text}`}
        </span>
        <span
          className={css({
            justifySelf: 'start',
            textStyle: 'listDetail',
            color: 'text.muted',
            '&[data-blocked=true]': {
              backgroundColor: 'bright.pink',
              color: 'text.onBright',
              borderRadius: 'block',
              paddingInline: '10px',
              paddingBlock: '5px',
            },
          })}
          data-blocked={place.level === 'blocked'}
        >
          {formatPlaceFacts(place)}
        </span>
        {place.kind === 'mail-domain' && place.place !== null ? (
          <span className={pageStyles.muted}>
            {place.place.startsWith('@*.')
              ? 'Every address at this domain and its subdomains'
              : 'Every address at this domain only'}
          </span>
        ) : null}
        {place.kind === 'site' && place.place?.startsWith('*.') === true ? (
          <span className={pageStyles.muted}>This site and every subdomain</span>
        ) : null}
      </div>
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

function PlaceControls(props: PlaceControlsProps): ReactNode {
  const place = props.place;
  const placeID = props.placeID;
  const changing = usePlaceChange(place);
  const change = changing.change;
  const nameButton = useRef<HTMLButtonElement>(null);
  const [isNaming, setIsNaming] = useState(false);
  const isOff = props.isOff || change.isPending;
  const isBlocked = place.level === 'blocked';
  const text = place.place;
  const wasNaming = useRef(false);

  useEffect(() => {
    if (wasNaming.current && !isNaming) {
      nameButton.current?.focus();
    }

    wasNaming.current = isNaming;
  }, [isNaming]);

  const close = (): void => {
    setIsNaming(false);
  };

  return (
    <>
      {isNaming ? (
        <PlaceNameForm
          isOff={isOff}
          name={place.name}
          onClosed={close}
          onName={(name) => {
            change.mutate({ kind: 'rename', placeID, name }, { onSuccess: close });
          }}
        />
      ) : (
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: '5',
            rowGap: '4',
            minHeight: '11',
          })}
        >
          {text === null ? null : (
            <>
              <Pressable
                kind="plain"
                size="small"
                label={isBlocked ? 'Mark known' : 'Block'}
                disabled={isOff}
                onClick={() => {
                  const next: PlaceChange = isBlocked
                    ? { kind: 'lift', placeID, becomes: 'known' }
                    : { kind: 'block', place: text };

                  change.mutate(next);
                }}
                type="button"
              />
              <TextAction
                size="note"
                ref={nameButton}
                disabled={isOff}
                onClick={() => {
                  setIsNaming(true);
                }}
                type="button"
              >
                {place.name === null ? 'Add a name' : 'Change name'}
              </TextAction>
            </>
          )}
          <TextAction
            size="note"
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
          </TextAction>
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
