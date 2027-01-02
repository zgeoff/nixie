import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { MoreButton } from '../../system/design/more-button/more-button.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { describePlaceError } from './describe-place-error.ts';
import { formatLevel, formatPlaceFacts } from './format-place-facts.ts';
import { PlaceEditor } from './place-editor.tsx';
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
    <li aria-label={text} className={pageStyles.row}>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '2', minWidth: '0' })}>
        <div className={css({ display: 'grid', flex: 1, gap: '1', minWidth: '0' })}>
          <span className={css({ textStyle: 'panelTitle' })}>{place.name ?? text}</span>
          {place.name === null ? null : <span>{text}</span>}
          <div
            className={css({
              display: 'flex',
              gap: '2',
              alignItems: 'center',
              flexWrap: 'wrap',
              textStyle: 'listDetail',
              color: 'text.muted',
            })}
          >
            <span
              className={css({
                display: 'inline-flex',
                alignItems: 'center',
                gap: '1',
                color: 'text',
                _before: {
                  content: '""',
                  borderRadius: 'round',
                  width: '2.5',
                  height: '2.5',
                  backgroundColor: 'text.muted',
                },
                '&[data-level=known]::before': { backgroundColor: 'bright.sky' },
                '&[data-level=blocked]::before': { backgroundColor: 'bright.pink' },
              })}
              data-level={place.level}
            >
              {formatLevel(place.level)}
            </span>
            <span>{formatPlaceFacts(place)}</span>
          </div>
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
          {place.place === null ? (
            <span>Its record is damaged. It still counts until you remove it.</span>
          ) : null}
        </div>
        {place.placeID === null ? null : <PlaceControls {...props} placeID={place.placeID} />}
      </div>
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

  const [opened, setOpened] = useState<{ mode: 'edit' | 'remove'; original: ListedPlace } | null>(
    null,
  );

  const isOff = props.isOff || change.isPending;

  const open = (mode: 'edit' | 'remove') => {
    change.reset();

    setOpened({ mode, original: place });
  };

  const close = () => {
    setOpened(null);
  };

  const original = opened?.original;

  const stale =
    original !== undefined &&
    (original.name !== place.name ||
      original.place !== place.place ||
      original.level !== place.level);

  const label = `Actions for ${place.place ?? placeID}`;

  const writeChange = (next: PlaceChange) => {
    if (!isOff && !stale) {
      change.mutate(next, { onSuccess: close });
    }
  };

  return (
    <>
      {place.place === null ? null : (
        <Pressable
          kind="plain"
          size="small"
          label="Edit"
          aria-label={`Edit ${place.place}`}
          aria-haspopup="dialog"
          disabled={isOff}
          onClick={() => {
            open('edit');
          }}
          type="button"
        />
      )}
      {isOff ? (
        <MoreButton disabled aria-label={label} />
      ) : (
        <ActionMenu
          label={label}
          items={[
            {
              label: 'Remove',
              onSelect: () => {
                open('remove');
              },
            },
          ]}
        />
      )}
      {opened === null ? null : (
        <ConfirmationDialog
          heading={opened.mode === 'edit' ? 'Edit place' : 'Remove this place?'}
          onDismiss={change.isPending ? null : close}
        >
          {stale && !change.isPending ? (
            <>
              <p role="alert">This place changed. Close and reopen it to see the latest details.</p>
              <Pressable kind="plain" size="medium" label="Close" onClick={close} />
            </>
          ) : null}
          {opened.mode === 'edit' &&
          opened.original.place !== null &&
          opened.original.level !== 'yours' &&
          (!stale || change.isPending) ? (
            <PlaceEditor
              destination={opened.original.place}
              placeID={placeID}
              name={opened.original.name}
              level={opened.original.level}
              isSite={place.kind === 'site'}
              isOff={isOff}
              pending={change.isPending}
              onSave={writeChange}
              onClosed={close}
            />
          ) : null}
          {opened.mode === 'remove' && (!stale || change.isPending) ? (
            <>
              <p>
                <strong>{opened.original.place ?? `Unreadable record ${placeID}`}</strong>
              </p>
              <p>
                {opened.original.level === 'blocked'
                  ? 'Removing this place lifts the block. Use your passkey to confirm.'
                  : 'This place will no longer count as known. Other rules can still allow contact.'}
              </p>
              <ConfirmButtons
                pending={change.isPending}
                disabled={isOff}
                cancelLabel="Keep"
                confirmLabel="Remove place"
                onCancel={close}
                onConfirm={() => {
                  const next: PlaceChange =
                    opened.original.level === 'blocked'
                      ? { kind: 'lift', placeID, becomes: 'removed' }
                      : { kind: 'remove', placeID };

                  writeChange(next);
                }}
              />
            </>
          ) : null}
          {changing.presses.map((press) => (
            <PressWait key={press.name} press={press} />
          ))}
          {change.isError ? (
            <p role="alert">{describePlaceError(formatLead(change.variables), change.error)}</p>
          ) : null}
        </ConfirmationDialog>
      )}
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
