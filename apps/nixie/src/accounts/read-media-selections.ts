import type { WiredRead } from '@heynixie/kernel';
import type { Selection } from '@heynixie/models';
import type { buildNixieCalls } from '../start/build-nixie-calls.ts';
import type { buildNixieImages } from '../start/build-nixie-images.ts';
import type { buildNixieRecordings } from '../start/build-nixie-recordings.ts';

interface Sources {
  readonly imaging: Pick<ReturnType<typeof buildNixieImages>, 'readSelections'>;
  readonly recordings: Pick<ReturnType<typeof buildNixieRecordings>, 'readSelection'>;
  readonly calls: Pick<ReturnType<typeof buildNixieCalls>, 'readSelection'>;
}

export async function readMediaSelections(
  wired: WiredRead,
  sources: Sources,
): Promise<readonly Selection[]> {
  const selected: Selection[] = [];

  if (wired.hasFeature('images')) {
    const profiles = await sources.imaging.readSelections(wired);

    for (const profile of profiles) {
      if (profile.connectionID !== undefined) {
        const sizes = Object.entries(profile.dollars);
        const resolutions = Object.entries(profile.resolutions ?? {});

        // A size can have its own rate even when the provider also quotes by resolution.
        const samePrice = sizes.every(([, price]) => price === profile.resolutions?.['1K']);

        const rates = (samePrice ? resolutions : [...sizes, ...resolutions]).map(
          ([unit, dollars]) => ({ unit, dollars }),
        );

        selected.push({
          name: profile.profile,
          connectionID: profile.connectionID,
          purpose: 'pictures',
          model: profile.model,
          rates,
        });
      }
    }
  }

  if (wired.hasFeature('recordings')) {
    const choice = await sources.recordings.readSelection(wired);

    if (choice.connectionID !== null) {
      selected.push({
        name: 'Recordings',
        connectionID: choice.connectionID,
        purpose: 'recordings',
        model: choice.model,
        rates: [
          { unit: 'second', dollars: choice.dollarsPerSecond },
          { unit: 'question', dollars: choice.dollarsPerQuestion },
        ],
      });
    }
  }

  if (wired.hasFeature('calls')) {
    const choice = await sources.calls.readSelection(wired);

    if (choice.connectionID !== undefined) {
      selected.push({
        name: 'Live calls',
        connectionID: choice.connectionID,
        purpose: 'live-speech',
        model: choice.model,
        rates: [{ unit: 'minute', dollars: choice.dollarsPerMinute }],
      });
    }
  }

  return selected;
}
