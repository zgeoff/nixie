import { Loading } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { useReadAct } from '../../../system/act/use-read-act.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { ChoiceList } from './choice-list.tsx';
import { isOfferedPlace } from './is-offered-place.ts';
import { PickerDialog } from './picker-dialog.tsx';
import type { PlaceSource } from './rule-places-context.ts';
import { RulePlacesContext } from './rule-places-context.ts';

interface PlacePickerProps {
  readonly places: string;
  readonly isDisabled: boolean;
  readonly onChange: (places: string) => void;
}

// Offers the places that nixie knows. It draws nothing where no module keeps any.
export function PlacePicker(props: PlacePickerProps): ReactNode {
  const source = use(RulePlacesContext);
  const modules = useWebModules();

  const isInstalled =
    source !== null && modules.some((module) => module.needs?.includes(source.operation) === true);

  return isInstalled ? (
    <PickerDialog
      closeLabel="Close place list"
      heading="Choose places"
      isDisabled={props.isDisabled}
      openLabel="Find a place"
    >
      <PlaceList {...props} source={source} />
    </PickerDialog>
  ) : null;
}

function PlaceList(props: PlacePickerProps & { readonly source: PlaceSource }): ReactNode {
  const source = props.source;
  const readAct = useReadAct();

  const read = useQuery({
    queryKey: [...buildOperationKey(source.operation), 'rule-choices'],
    queryFn: () => source.read(readAct),
    retry: false,
  });

  return (
    <>
      {read.isPending ? <Loading>Loading places…</Loading> : null}
      <ReadProblem read={read}>
        The places did not load. You can still enter one manually.
      </ReadProblem>
      <ChoiceList
        choices={read.data
          ?.filter((place) => isOfferedPlace(place.value))
          .map((place) => ({
            value: place.value,
            label: place.label,
            detail: place.detail,
            group: place.group ?? 'Places',
            words: [place.value, place.label],
          }))}
        emptyWords="No places found. You can still enter one in Places."
        lines={props.places}
        onLines={props.onChange}
        searchLabel="Search places"
      />
    </>
  );
}
