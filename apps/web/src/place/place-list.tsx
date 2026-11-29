import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { PlaceAddForm } from './place-add-form';
import type { ListedPlace } from './sort-places';
import { sortPlaces } from './sort-places';
import { usePlaceWrites } from './use-place-writes';

const row = css({
  alignItems: 'center',
  borderBottomWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  paddingBlock: '2',
});

const keyText = css({ flexBasis: '16rem', flexGrow: '1', wordBreak: 'break-all' });
const meta = css({ fontSize: 'sm', opacity: '0.8' });

const addedByWords: Readonly<Record<ListedPlace['addedBy'], string>> = {
  you: 'you',
  proposal: "nixie's proposal",
  card: 'an approval card',
  seed: 'the definitions repo',
  nixie_own: 'nixie itself',
};

const kindWords: Readonly<Record<ListedPlace['kind'], string>> = {
  site: 'website',
  address: 'address',
  mail_domain: 'mail domain',
  phone: 'phone number',
  handle: 'chat handle',
  raw: 'exact text',
};

export function PlaceList(): ReactNode {
  const nixie = useNixieClient();
  const writer = usePlaceWrites();
  const isHydrated = useIsHydrated();

  const list = useQuery({
    ...nixie.queryUtils.places.list.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  const places = list.isError ? [] : sortPlaces(list.data?.places ?? []);
  const isDisabled = writer.isPending || !isHydrated;

  return (
    <>
      <PlaceAddForm
        isDisabled={isDisabled}
        onAdd={(draft, onDone) => {
          writer.write({ action: 'add', ...draft }, onDone);
        }}
      />
      {writer.message === null ? null : <p role="alert">{writer.message}</p>}
      {list.isError ? <p role="alert">The places did not load. Reload to try again.</p> : null}
      {list.isSuccess && places.length === 0 ? <p>nixie holds no places yet.</p> : null}
      <ul aria-label="Places">
        {places.map((place) => (
          <li aria-label={place.key} className={row} key={place.placeID}>
            <span className={keyText}>
              <code>{place.key}</code>
              <span className={meta}> {kindWords[place.kind]}</span>
            </span>
            <PlaceControls
              isDisabled={isDisabled}
              onChange={(change) => {
                writer.write({ action: 'change', placeID: place.placeID, ...change });
              }}
              onRemove={() => {
                writer.write({ action: 'remove', placeID: place.placeID });
              }}
              place={place}
            />
            <span className={meta}>
              Added by {addedByWords[place.addedBy]}
              {' · last used '}
              {formatDate(place.lastUsedAt)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

interface PlaceEdit {
  readonly trust: 'blocked' | 'known' | 'read' | 'act' | undefined;
  readonly name: string | null | undefined;
}

interface PlaceControlsProps {
  readonly isDisabled: boolean;
  readonly place: ListedPlace;
  readonly onChange: (change: PlaceEdit) => void;
  readonly onRemove: () => void;
}

const levels = css({ display: 'flex', gap: '2' });
const levelChoice = css({ alignItems: 'center', display: 'flex', gap: '1' });

const levelChoices = [
  { value: 'blocked', label: 'Blocked' },
  { value: 'known', label: 'Known' },
  { value: 'read', label: 'Read' },
  { value: 'act', label: 'Act' },
] as const;

// One of your own addresses has no controls, because nothing here changes it.
function PlaceControls(props: PlaceControlsProps): ReactNode {
  const place = props.place;

  if (place.trust === 'self') {
    return <span>Your own</span>;
  }

  return (
    <>
      <div aria-label={`Level of ${place.key}`} className={levels} role="radiogroup">
        {levelChoices.map((choice) => (
          <label className={levelChoice} key={choice.value}>
            <input
              aria-label={`${choice.label} for ${place.key}`}
              checked={place.trust === choice.value}
              disabled={props.isDisabled}
              name={`level-${place.placeID}`}
              onChange={() => {
                props.onChange({ trust: choice.value, name: undefined });
              }}
              type="radio"
            />
            {choice.label}
          </label>
        ))}
      </div>
      <input
        aria-label={`Name of ${place.key}`}
        defaultValue={place.name ?? ''}
        disabled={props.isDisabled}
        key={place.name ?? ''}
        onBlur={(event) => {
          const name = event.target.value;

          if (name !== (place.name ?? '')) {
            props.onChange({ trust: undefined, name: name === '' ? null : name });
          }
        }}
      />
      <button
        aria-label={`Remove ${place.key}`}
        disabled={props.isDisabled}
        onClick={props.onRemove}
        type="button"
      >
        Remove
      </button>
    </>
  );
}

function formatDate(date: Date | null): string {
  return date === null ? 'never' : date.toISOString().slice(0, 10);
}
