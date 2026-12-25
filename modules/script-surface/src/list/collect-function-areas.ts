import { fillOwnerText } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { getArea } from '../functions/get-area.ts';

export interface AreaFunction {
  // As a script writes it, such as garden.openDoor.
  readonly path: string;
  readonly listing: Listing;
}

// The functions that a script finds under one name, from nixie or from one connected server.
export interface FunctionArea {
  readonly name: string;

  // One line that says what the functions do, or null when nothing says it of exactly these.
  readonly about: string | null;
  readonly isFromOutside: boolean;
  readonly functions: readonly AreaFunction[];
}

// Each area by name. What a server brings has an area apart, so its words never stand for nixie's.
export function collectFunctionAreas(
  functions: ReadonlyMap<string, Listing>,
  ownerName: string,
): readonly FunctionArea[] {
  const all = [...functions].map(([path, listing]) => ({ path, listing }));

  const areas = Map.groupBy(all, (one) =>
    one.listing.isFromOutside
      ? `${getArea(one.path)} ${one.listing.group.name}`
      : getArea(one.path),
  );

  return [...areas.values()]
    .flatMap((members) => {
      const [first] = members;

      return first === undefined
        ? []
        : [
            {
              name: getArea(first.path),
              about: pickAbout(first.listing, members, all, ownerName),
              isFromOutside: first.listing.isFromOutside,
              functions: members,
            },
          ];
    })
    .toSorted((first, second) => compareAreas(first, second));
}

// A feature's line covers all that the feature brings, so it fits only an area that holds all of that and
// nothing else. Words from outside stay as they came, so nothing in them reads as nixie's.
function pickAbout(
  listing: Listing,
  members: readonly AreaFunction[],
  all: readonly AreaFunction[],
  ownerName: string,
): string | null {
  const group = listing.group;

  if (listing.isFromOutside || group.about === null) {
    return group.about;
  }

  const isWhole =
    members.every((one) => one.listing.group.name === group.name) &&
    all.filter((one) => !one.listing.isFromOutside && one.listing.group.name === group.name)
      .length === members.length;

  return isWhole ? fillOwnerText(group.about, ownerName) : null;
}

// nixie's own area comes before a server's of the same name.
function compareAreas(first: FunctionArea, second: FunctionArea): number {
  if (first.name === second.name) {
    return Number(first.isFromOutside) - Number(second.isFromOutside);
  }

  return first.name < second.name ? -1 : 1;
}
