import { match } from 'ts-pattern';
import type { ActDeps } from '../act/types.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { buildFeatureNetwork } from '../network/build-feature-network.ts';
import { createNetworkPass } from '../network/create-network-pass.ts';
import { toRequestOrigin } from '../network/to-request-origin.ts';
import type { AskedNetwork, FeatureNetwork, NetworkAsked, Reach } from '../network/types.ts';
import { parseContact } from '../places/parse-contact.ts';
import type { ContactPlace } from '../places/types.ts';
import { RULING_STANDS_MS } from './constants.ts';
import type { FeatureWork, RefusedPlaces } from './create-refused-places.ts';
import { judgePlace } from './judge-place.ts';
import type { JudgedPlace, NamedPlace } from './judge-place.ts';
import { RuledOutError } from './ruled-out-error.ts';
import { watchSocket } from './watch-socket.ts';
import { writeReachRulings } from './write-reach-rulings.ts';
import type { ReachRuling } from './write-reach-rulings.ts';

export interface WorkNetworkDeps extends Pick<ActDeps, 'context' | 'env'> {
  // How a ruling is written, for a worker whose commits stop with it.
  readonly write: KernelContext['write'];

  // What the work read its places from, for the record of a ruling to follow into a forget.
  readonly sources: readonly SubjectRef[];
}

interface Standing extends NamedPlace {
  judged: JudgedPlace;

  // When the rules were asked.
  atMs: number;
}

const NOT_JUDGED: JudgedPlace = {
  isAllowed: false,
  reason: 'the rules gave no answer',
  ruling: null,
};

// What stands for a place that no request can use, whose words may hold more than a place.
const MALFORMED = 'a malformed address';
const MALFORMED_PLACE: ContactPlace = { origin: MALFORMED, within: null };

// Opens a network for work with no action, held to the places that the rules allow it. The rules
// judge each place alone, so one that is refused stops no other. A ruling stands for a minute, and
// after that the next request asks again.
export async function openWorkNetwork(
  deps: WorkNetworkDeps,
  asked: NetworkAsked,
): Promise<AskedNetwork> {
  const context = deps.context;

  // What the work would do may have been done since the copy was taken.
  if (context.restored.copyID !== null && asked.runsWhileHeld !== true) {
    return buildRestoredNetwork(asked);
  }

  const by = { feature: asked.feature, work: asked.work };
  const parsed = asked.reaches.map((reach) => parseReach(reach));
  const named = parsed.flatMap((reach) => (reach.kind === 'named' ? [reach.named] : []));
  const malformed = parsed.flatMap((reach) => (reach.kind === 'malformed' ? [reach.reason] : []));

  const end = new AbortController();

  const ended = AbortSignal.any([asked.signal, context.signal, end.signal]);

  const release = context.refusedPlaces.keepNamed(by, [
    ...named.map((entry) => entry.place),
    ...malformed.map(() => MALFORMED_PLACE),
  ]);

  ended.addEventListener('abort', release, { once: true });

  for (const reason of malformed) {
    context.refusedPlaces.add(by, MALFORMED_PLACE, reason);
  }

  const standings: Standing[] = named.map((entry) => ({
    place: entry.place,
    coveredBy: entry.coveredBy,
    judged: NOT_JUDGED,
    atMs: context.clock.now(),
  }));

  const pass = createNetworkPass([], ended);
  const work = buildFeatureNetwork(context.network, pass);

  // Has the rules judge these places, and holds the work to the answers before it records them. So a
  // store that can't take the record never keeps a refused place open.
  const judge = async (entries: readonly Standing[]): Promise<void> => {
    const atMs = context.clock.now();

    const judged = await readJudged(deps, by, entries);

    const pairs = entries.map((entry, index) => ({ entry, found: judged[index] ?? NOT_JUDGED }));

    // An answer that came late never takes the place of a newer one.
    const current = pairs.filter((pair) => pair.entry.atMs <= atMs);

    for (const pair of current) {
      pair.entry.judged = pair.found;
      pair.entry.atMs = atMs;
    }

    pass.replace(listAllowed(standings));

    writeRefusals(context.refusedPlaces, by, pairs);

    try {
      await writeReachRulings(context, deps.write, by, collectRulings(pairs, deps.sources));
    } catch (error) {
      for (const pair of current) {
        pair.entry.judged = NOT_JUDGED;
      }

      pass.replace(listAllowed(standings));
      throw error;
    }
  };

  try {
    await judge(standings);
  } catch (error) {
    end.abort(error);
    throw error;
  }

  // The places of the site that may be reached now, once the rules were asked again where they must
  // be. Throws when they allow none. A URL that no request can use goes on to the pass, which refuses
  // it in words of its own.
  const enter = async (url: string, isAskedAfresh: boolean): Promise<readonly Standing[]> => {
    const origin = toRequestOrigin(url);
    const atSite = standings.filter((entry) => entry.place.origin === origin);

    await judge(atSite.filter((entry) => isDue(entry, context.clock.now(), isAskedAfresh)));

    const open = atSite.filter((entry) => entry.judged.isAllowed);
    const [refused] = atSite;

    if (refused !== undefined && open.length === 0) {
      throw buildRefusal(refused);
    }

    return open;
  };

  const send: FeatureNetwork['fetch'] = async (url, init) => {
    await enter(url, false);

    return work.network.fetch(url, init);
  };

  const connect: FeatureNetwork['connect'] = async (url, init) => {
    const open = await enter(url, true);

    // A pass of its own, so the socket can take no range that the look below doesn't ask about.
    const own = createNetworkPass(listAllowed(open), ended);

    return watchSocket(context.clock, {
      open: (signal) =>
        buildFeatureNetwork(context.network, own).network.connect(url, { ...init, signal }),
      signal: init?.signal ?? null,
      ended,

      // Which range the socket went to is not known here, so a refusal of any it could have taken
      // closes it.
      readRefusal: async () => {
        await judge(open);

        const refused = open.find((entry) => !entry.judged.isAllowed);

        return refused === undefined ? null : buildRefusal(refused);
      },
    });
  };

  return {
    network: { fetch: send, connect },
    refused: [
      ...malformed.map((reason) => ({ origin: MALFORMED, reason })),
      ...standings
        .filter((entry) => !entry.judged.isAllowed)
        .map((entry) => ({ origin: entry.place.origin, reason: entry.judged.reason })),
    ],
    close: () => {
      end.abort(new Error('the work has ended'));
    },
  };
}

const RESTORED_REASON = 'nixie runs on a restored copy, and waits until you resume it';

function buildRestoredNetwork(asked: NetworkAsked): AskedNetwork {
  return {
    network: { fetch: refuseRestored, connect: refuseRestored },
    refused: asked.reaches.map((reach) => ({ origin: reach.origin, reason: RESTORED_REASON })),
    close: () => {},
  };
}

function refuseRestored(url: string): Promise<never> {
  return Promise.reject(
    new RuledOutError(toRequestOrigin(url) ?? MALFORMED, RESTORED_REASON, { canClear: true }),
  );
}

type ParsedReach =
  | { readonly kind: 'named'; readonly named: NamedPlace }
  | { readonly kind: 'malformed'; readonly reason: string };

function parseReach(reach: Reach): ParsedReach {
  const contact =
    reach.within === undefined ? reach.origin : { origin: reach.origin, within: reach.within };

  return match(parseContact(contact))
    .returnType<ParsedReach>()
    .with({ kind: 'parsed' }, (parsed) => ({
      kind: 'named',
      named: { place: parsed.place, coveredBy: reach.coveredBy ?? null },
    }))
    .with({ kind: 'invalid' }, (invalid) => ({ kind: 'malformed', reason: invalid.reason }))
    .exhaustive();
}

// Judges each place in one read.
function readJudged(
  deps: WorkNetworkDeps,
  by: FeatureWork,
  named: readonly NamedPlace[],
): Promise<readonly JudgedPlace[]> {
  if (named.length === 0) {
    return Promise.resolve([]);
  }

  return deps.context.read(async (ktx) => {
    const places: JudgedPlace[] = [];

    for (const entry of named) {
      const place = await judgePlace(deps, ktx, by, entry);

      places.push(place);
    }

    return places;
  });
}

function listAllowed(standings: readonly Standing[]): readonly ContactPlace[] {
  return standings.filter((entry) => entry.judged.isAllowed).map((entry) => entry.place);
}

interface FoundPlace {
  readonly entry: NamedPlace;
  readonly found: JudgedPlace;
}

// Lists the refused places for the user, and takes off each that is allowed.
function writeRefusals(
  refusedPlaces: RefusedPlaces,
  by: FeatureWork,
  pairs: readonly FoundPlace[],
): void {
  for (const pair of pairs) {
    if (pair.found.isAllowed) {
      refusedPlaces.clear(by, pair.entry.place);
    } else {
      refusedPlaces.add(by, pair.entry.place, pair.found.reason);
    }
  }
}

function collectRulings(
  pairs: readonly FoundPlace[],
  sources: readonly SubjectRef[],
): readonly ReachRuling[] {
  return pairs.flatMap((pair) => {
    const entry = pair.entry;
    const found = pair.found;
    const covers = entry.coveredBy === null ? [] : [{ type: 'kernel.action', id: entry.coveredBy }];

    return found.ruling === null
      ? []
      : [
          {
            place: entry.place,
            ruling: found.ruling,
            reason: found.reason,
            copies: [...sources, ...covers],
          },
        ];
  });
}

// Whether the rules must be asked again before a request. What an action covers holds only while the
// action stands, so that is looked up each time. Rules that could not say are left for a minute.
function isDue(entry: Standing, nowMs: number, isAskedAfresh: boolean): boolean {
  if (nowMs - entry.atMs >= RULING_STANDS_MS) {
    return true;
  }

  const isCovered = entry.judged.isAllowed && entry.judged.ruling === 'ask';

  return entry.judged.ruling !== null && (isAskedAfresh || isCovered);
}

function buildRefusal(entry: Standing): RuledOutError {
  return new RuledOutError(entry.place.origin, entry.judged.reason, {
    canClear: entry.judged.ruling === null,
  });
}
