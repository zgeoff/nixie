import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { escapeControls } from '../host/escape-controls.ts';
import type { HOST_ACTIONS } from '../start/constants.ts';
import type { PlaceCommand } from './parse-place-args.ts';

export interface PlaceCommandRun {
  readonly socketPath: string;
  readonly command: PlaceCommand;
  readonly requestAction: (action: HostAction) => Promise<LongHostAnswer<HostActionAnswer>>;
  readonly print: (line: string) => void;
}

const listedPlace = z.object({
  // null for one of your own places, which nothing stores
  placeID: z.string().nullable(),

  // null when its record is damaged
  place: z.string().nullable(),
  kind: z.string(),
  level: z.string(),
  name: z.string().nullable(),

  // left out for one of your own places
  addedBy: z.string().exactOptional(),
  addedAtMs: z.number().nullable(),
});

// isNew is false for a place that was known already, and placeID is null for one of your own places.
const markedPlace = z.object({ placeID: z.string().nullable(), isNew: z.boolean() });
const markedPlaces = z.object({ marked: z.tuple([markedPlace]) });

// A rule of yours asks first, nothing came of it, or nixie had the command and gave no answer, so it may
// have made the change.
type Undone =
  | { readonly kind: 'asked' }
  | { readonly kind: 'refused' | 'unfinished'; readonly detail: string };

type PlaceAnswer =
  | { readonly kind: 'listed'; readonly places: readonly z.output<typeof listedPlace>[] }
  | ({ readonly kind: 'marked' } & z.output<typeof markedPlace>)
  | { readonly kind: 'unmarked' }
  | Undone;

// Asks the running nixie, and prints what came of it as one line of JSON. Returns the exit code.
export async function runPlaceCommand(run: PlaceCommandRun): Promise<number> {
  const answer = await match(run.command)
    .returnType<Promise<PlaceAnswer>>()
    .with({ kind: 'list' }, () => listEveryPlace(run))
    .with({ kind: 'mark-known' }, async (mark) => {
      const { kind: _kind, ...input } = mark;

      const acted = await act(run, 'places.mark', { places: [input] });

      return acted.kind === 'done'
        ? { kind: 'marked', ...markedPlaces.parse(acted.value).marked[0] }
        : acted;
    })
    .with({ kind: 'unmark' }, async (unmark) => {
      const acted = await act(run, 'places.remove', { placeID: unmark.placeID });

      return acted.kind === 'done' ? { kind: 'unmarked' } : acted;
    })
    .exhaustive();

  // a name may come from outside, such as from a proposal of the assistant
  run.print(escapeControls(JSON.stringify(answer)));

  return match(answer)
    .with({ kind: P.union('asked', 'refused', 'unfinished') }, () => 1)
    .with({ kind: P.union('listed', 'marked', 'unmarked') }, () => 0)
    .exhaustive();
}

const listPage = z.object({ places: z.array(listedPlace), nextAfter: z.string().nullable() });

// Every place, page by page.
async function listEveryPlace(run: PlaceCommandRun): Promise<PlaceAnswer> {
  const places: z.output<typeof listedPlace>[] = [];
  let next: { readonly after?: string } = {};

  for (;;) {
    const acted = await act(run, 'places.list', { detail: true, limit: 200, ...next });

    if (acted.kind === 'refused' && next.after !== undefined) {
      return {
        kind: 'refused',
        detail: `the list stopped part way, so run the command again: ${acted.detail}`,
      };
    }

    if (acted.kind !== 'done') {
      return acted;
    }

    const page = listPage.parse(acted.value);

    places.push(...page.places);

    if (page.nextAfter === null) {
      return { kind: 'listed', places };
    }

    next = { after: page.nextAfter };
  }
}

type Acted = { readonly kind: 'done'; readonly value: unknown } | Undone;

async function act(
  run: Pick<PlaceCommandRun, 'requestAction' | 'socketPath'>,
  operation: (typeof HOST_ACTIONS)[number],
  input: HostAction['input'],
): Promise<Acted> {
  const requested = await run.requestAction({ operation, input });

  return match(requested)
    .returnType<Acted>()
    .with({ kind: 'answered' }, (answered) => answered.answer)
    .with({ kind: 'not-running' }, () => ({
      kind: 'refused',
      detail: `no nixie answers at ${run.socketPath}; run nixie start first`,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      detail: `nixie answered ${failed.detail}`,
    }))
    .with({ kind: 'cut-off' }, (cut) => ({
      kind: 'unfinished',
      detail: `nixie stopped answering, and may have made the change: ${cut.detail}`,
    }))
    .with({ kind: 'unfinished' }, () => ({
      kind: 'unfinished',
      detail: 'nixie took the command, and has not answered it yet',
    }))
    .exhaustive();
}
