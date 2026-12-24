import type { PlaceAnswer, PlaceCommand } from '@heynixie/contract/host';
import { field } from '@heynixie/kernel';
import type { ActionResult, SubjectID } from '@heynixie/kernel';
import { describePlaceRefusal } from '@heynixie/places';
import type { PlaceRefusal } from '@heynixie/places';
import { P, match } from 'ts-pattern';
import type { NixieHost } from '../start/open-nixie-host.ts';

const placeID = field.id('places.place');

type HostCommands = Pick<NixieHost['hostCommands'], 'act'>;

// Runs one command about places as the host command, so the rules judge it, and says what came of it
// in the host contract's words.
export function runPlaceOperation(
  hostCommands: HostCommands,
  command: PlaceCommand,
): Promise<PlaceAnswer> {
  return match(command)
    .with({ kind: 'list' }, () => listEveryPlace(hostCommands))
    .with({ kind: 'mark-known' }, async (mark) => {
      const marked = await hostCommands.act('places.mark', {
        place: mark.place,
        ...(mark.name === undefined ? {} : { name: mark.name }),
      });

      return marked.kind === 'done'
        ? { kind: 'marked' as const, placeID: marked.value.placeID, isNew: marked.value.isNew }
        : toUndone(marked);
    })
    .with({ kind: 'unmark' }, async (unmark) => {
      const removed = await hostCommands.act('places.remove', {
        placeID: placeID.parse(unmark.placeID),
      });

      return removed.kind === 'done' ? { kind: 'unmarked' as const } : toUndone(removed);
    })
    .exhaustive();
}

type ListedAnswer = Extract<PlaceAnswer, { kind: 'listed' }>;

// Every place, page by page.
async function listEveryPlace(hostCommands: HostCommands): Promise<PlaceAnswer> {
  const places: ListedAnswer['places'] = [];
  let next: { readonly after?: SubjectID<'places.place'> } = {};

  for (;;) {
    const listed = await hostCommands.act('places.list', { limit: 200, ...next });

    if (listed.kind !== 'done') {
      return listed.kind === 'refused'
        ? { kind: 'refused', reason: 'changed', detail: 'The list changed. Run the command again.' }
        : toUndone(listed);
    }

    places.push(...listed.value.places);

    if (listed.value.nextAfter === null) {
      return { kind: 'listed', places };
    }

    next = { after: listed.value.nextAfter };
  }
}

function toUndone(result: ActionResult<unknown, PlaceRefusal>): PlaceAnswer {
  return match(result)
    .returnType<PlaceAnswer>()
    .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
    .with({ kind: 'refused' }, (refused) => ({
      kind: 'refused',
      reason: refused.refusal.kind,
      detail: describePlaceRefusal(refused.refusal),
    }))
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'refused',
      reason: 'denied',
      detail: denied.reason.text,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: failed.reason,
    }))
    .with(P._, (other) => {
      throw new Error(`a places command answered ${other.kind}`);
    })
    .exhaustive();
}
