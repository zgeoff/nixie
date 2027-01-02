import type { ListedScreen, Placement } from './types.ts';

const list = new Intl.ListFormat('en');

// Where an instance is, with the region, such as: On Hall tablet (main). In the saved layout Morning of
// Hall tablet (side).
export function formatPlacements(
  placements: readonly Placement[],
  screens: readonly Pick<ListedScreen, 'screenID' | 'name'>[],
): string {
  const places = placements.map((place) => {
    const screen = screens.find((one) => one.screenID === place.screenID)?.name ?? place.screenID;

    return { layout: place.layout, words: `${screen} (${place.region})` };
  });

  const shown = places.filter((place) => place.layout === null).map((place) => place.words);

  const saved = places
    .filter((place) => place.layout !== null)
    .map((place) => `${place.layout ?? ''} of ${place.words}`);

  const onScreens = shown.length === 0 ? 'Not displayed' : `On ${list.format(shown)}`;

  if (saved.length === 0) {
    return onScreens;
  }

  const noun = saved.length === 1 ? 'layout' : 'layouts';

  return `${onScreens}. In the saved ${noun} ${list.format(saved)}`;
}
