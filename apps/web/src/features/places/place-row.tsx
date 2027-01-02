import { ActionMenu, Badge, MoreButton, Pressable, Row } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { formatLevel, formatPlaceFacts } from './format-place-facts.ts';
import { PlaceDialog } from './place-dialog.tsx';
import type { ListedPlace } from './types.ts';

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
    <Row
      aria-label={text}
      end={place.placeID === null ? null : <PlaceControls {...props} placeID={place.placeID} />}
      facts={
        <>
          {place.name === null ? null : <p>{text}</p>}
          <p>{formatPlaceFacts(place)}</p>
          {place.kind === 'mail-domain' && place.place !== null ? (
            <p>
              {place.place.startsWith('@*.')
                ? 'Every address at this domain and its subdomains'
                : 'Every address at this domain only'}
            </p>
          ) : null}
          {place.kind === 'site' && place.place?.startsWith('*.') === true ? (
            <p>This site and every subdomain</p>
          ) : null}
          {place.place === null ? (
            <p>Its record is damaged. It still counts until you remove it.</p>
          ) : null}
        </>
      }
      mark={<Badge tone="plain">{formatLevel(place.level)}</Badge>}
      title={place.name ?? text}
    />
  );
}

interface PlaceControlsProps extends PlaceRowProps {
  readonly placeID: string;
}

function PlaceControls(props: PlaceControlsProps): ReactNode {
  const place = props.place;
  const [opened, setOpened] = useState<'edit' | 'remove' | null>(null);
  const label = `Actions for ${place.place ?? props.placeID}`;

  return (
    <>
      {place.place === null ? null : (
        <Pressable
          kind="plain"
          size="small"
          label="Edit"
          aria-label={`Edit ${place.place}`}
          aria-haspopup="dialog"
          disabled={props.isOff}
          onClick={() => {
            setOpened('edit');
          }}
        />
      )}
      {props.isOff ? (
        <MoreButton disabled aria-label={label} />
      ) : (
        <ActionMenu
          label={label}
          items={[
            {
              label: 'Remove',
              onSelect: () => {
                setOpened('remove');
              },
            },
          ]}
        />
      )}
      {opened === null ? null : (
        <PlaceDialog
          isOff={props.isOff}
          mode={opened}
          onClose={() => {
            setOpened(null);
          }}
          place={place}
          placeID={props.placeID}
        />
      )}
    </>
  );
}
