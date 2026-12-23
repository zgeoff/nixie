import { match } from 'ts-pattern';
import type { ActDeps } from '../act/types.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { buildFeatureNetwork } from '../network/build-feature-network.ts';
import { createNetworkPass } from '../network/create-network-pass.ts';
import { PlaceRefusedError } from '../network/place-refused-error.ts';
import { toRequestOrigin } from '../network/to-request-origin.ts';
import type { AskedNetwork, FeatureNetwork, NetworkAsked, Reach } from '../network/types.ts';
import { parseContact } from '../places/parse-contact.ts';
import type { ContactPlace } from '../places/types.ts';
import { RULING_STANDS_MS } from './constants.ts';
import type { FeatureWork } from './create-refused-places.ts';
import { judgePlace } from './judge-place.ts';
import type { JudgedPlace, NamedPlace } from './judge-place.ts';
import { watchSocket } from './watch-socket.ts';
import { writeReachRulings } from './write-reach-rulings.ts';

export interface WorkNetworkDeps extends Pick<ActDeps, 'context' | 'env'> {
  // How a ruling is written, for a worker whose commits stop with it.
  readonly write: KernelContext['write'];
}

interface Standing extends NamedPlace {
  judged: JudgedPlace;
  atMs: number;
}

interface EnteredSite {
  readonly origin: string;

  // The places that let the request in.
  readonly open: readonly Standing[];
}

const NOT_JUDGED: JudgedPlace = {
  isAllowed: false,
  reason: 'the rules gave no answer',
  ruling: null,
};

// Opens a network for work with no action, held to the places that the rules allow it. The rules
// judge each place alone, so one that is refused stops no other. A ruling stands for a minute, and
// after that the next request asks again.
export async function openWorkNetwork(
  deps: WorkNetworkDeps,
  asked: NetworkAsked,
): Promise<AskedNetwork> {
  const context = deps.context;
  const by = { feature: asked.feature, work: asked.work };
  const parsed = asked.reaches.map((reach) => parseReach(reach));
  const named = parsed.flatMap((reach) => (reach.kind === 'named' ? [reach.named] : []));

  const malformed = parsed.flatMap((reach) =>
    reach.kind === 'malformed' ? [{ origin: 'a malformed address', reason: reach.reason }] : [],
  );

  context.refusedPlaces.keepNamed(
    by,
    named.map((entry) => entry.place),
  );

  const judged = await judgeAll(deps, by, named);

  const standings: Standing[] = named.map((entry, index) => ({
    place: entry.place,
    coveredBy: entry.coveredBy,
    judged: judged[index] ?? NOT_JUDGED,
    atMs: context.clock.now(),
  }));

  const end = new AbortController();

  const ended = AbortSignal.any([asked.signal, context.signal, end.signal]);
  const pass = createNetworkPass(listAllowed(standings), ended);
  const work = buildFeatureNetwork(context.network, pass);

  // Asks again about each of the site's places whose ruling has stood this long.
  const refresh = async (origin: string, standsMs: number): Promise<readonly Standing[]> => {
    const atSite = standings.filter((entry) => entry.place.origin === origin);

    const old = atSite.filter(
      (entry) => context.clock.now() - entry.atMs >= standsMs || entry.judged.ruling === null,
    );

    const again = await judgeAll(deps, by, old);

    for (const [index, entry] of old.entries()) {
      entry.judged = again[index] ?? NOT_JUDGED;
      entry.atMs = context.clock.now();
    }

    pass.replace(listAllowed(standings));

    return atSite;
  };

  // A URL that no request can use goes on to the pass, which refuses it in words of its own.
  const enter = async (url: string): Promise<EnteredSite> => {
    const origin = toRequestOrigin(url);

    if (origin === null) {
      return { origin: 'a malformed address', open: [] };
    }

    const atSite = await refresh(origin, RULING_STANDS_MS);

    const [refused] = atSite;

    if (refused !== undefined && !atSite.some((entry) => entry.judged.isAllowed)) {
      throw new PlaceRefusedError(origin, refused.judged.reason, {
        canClear: refused.judged.ruling === null,
      });
    }

    return { origin, open: atSite.filter((entry) => entry.judged.isAllowed) };
  };

  const send: FeatureNetwork['fetch'] = async (url, init) => {
    await enter(url);

    return work.network.fetch(url, init);
  };

  const connect: FeatureNetwork['connect'] = async (url, init) => {
    const site = await enter(url);

    return watchSocket(context.clock, {
      open: (signal) => work.network.connect(url, { ...init, signal }),
      signal: init?.signal ?? null,
      ended,

      // Which range the socket went to is not known here, so a refusal of any it could have taken
      // closes it. Rules that can't say leave it alone until they can.
      readRefusal: async () => {
        await refresh(site.origin, 0);

        const refused = site.open.find(
          (entry) => !entry.judged.isAllowed && entry.judged.ruling !== null,
        );

        return refused === undefined
          ? null
          : new PlaceRefusedError(site.origin, refused.judged.reason);
      },
    });
  };

  return {
    network: { fetch: send, connect },
    refused: [
      ...malformed,
      ...standings
        .filter((entry) => !entry.judged.isAllowed)
        .map((entry) => ({ origin: entry.place.origin, reason: entry.judged.reason })),
    ],
    close: () => {
      end.abort(new Error('the work has ended'));
    },
  };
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

// Judges each place in one read, records what is new, and lists the refused ones for the user.
async function judgeAll(
  deps: WorkNetworkDeps,
  by: FeatureWork,
  named: readonly NamedPlace[],
): Promise<readonly JudgedPlace[]> {
  if (named.length === 0) {
    return [];
  }

  const context = deps.context;

  const judged = await context.read(async (ktx) => {
    const places: JudgedPlace[] = [];

    for (const entry of named) {
      const place = await judgePlace(deps, ktx, by, entry);

      places.push(place);
    }

    return places;
  });

  const rulings = named.flatMap((entry, index) => {
    const found = judged[index] ?? NOT_JUDGED;

    return found.ruling === null
      ? []
      : [{ place: entry.place, ruling: found.ruling, reason: found.reason }];
  });

  await writeReachRulings(context, deps.write, by, rulings);

  for (const [index, entry] of named.entries()) {
    const found = judged[index] ?? NOT_JUDGED;

    if (found.isAllowed) {
      context.refusedPlaces.clear(by, entry.place);
    } else {
      context.refusedPlaces.add(by, entry.place, found.reason);
    }
  }

  return judged;
}

function listAllowed(standings: readonly Standing[]): readonly ContactPlace[] {
  return standings.filter((entry) => entry.judged.isAllowed).map((entry) => entry.place);
}
