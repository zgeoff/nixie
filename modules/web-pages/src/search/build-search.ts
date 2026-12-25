import { done, refuse } from '@heynixie/kernel';
import type { Operation, SealedSecret, WiredRead, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { parsePageAddress } from '../address/parse-page-address.ts';
import { NOTHING_REACHED, SEARCH_SUBJECT_TYPE, WEB_KINDS } from '../constants.ts';
import { escapeLinkTags } from '../links/escape-link-tags.ts';
import { writeLinkNumbers } from '../links/write-link-numbers.ts';
import type { FoundHit, WebOptions, WebScope, WebSettings } from '../types.ts';
import { describeSearchRefusal } from './describe-search-refusal.ts';
import { readSearchDay } from './read-search-day.ts';
import { readSearchHits } from './read-search-hits.ts';
import type { SearchEnd } from './read-search-hits.ts';
import { searchInput } from './search-input.ts';
import type { SearchCall } from './search-input.ts';
import { searchIntent } from './search-intent.ts';
import type { SearchIntent } from './search-intent.ts';
import { searchOutput } from './search-output.ts';
import type { SearchOutput } from './search-output.ts';
import { searchRefusal } from './search-refusal.ts';
import type { SearchRefusal } from './search-refusal.ts';

interface KeyTx {
  readonly wired: WiredRead;
}

export interface SearchOperationDeps extends Pick<
  WebOptions,
  'clock' | 'paid' | 'readTranscript' | 'readZone' | 'search'
> {
  readonly settings: WebSettings;

  // the key in use, or null
  readonly readKey: (tx: KeyTx) => Promise<SealedSecret | null>;
}

const USUAL_HITS = 10;

// longer than the time limit of the search itself, whose end then reaches the caller
const SEARCH_WAIT_MS = 20_000;

export function buildSearch(
  deps: SearchOperationDeps,
): Operation<
  WebScope,
  SearchCall,
  SearchOutput,
  SearchRefusal,
  undefined,
  SearchIntent,
  SearchEnd
> {
  const paid = deps.paid;
  const search = deps.search;
  const settings = deps.settings;
  const place = toProviderPlace(search.address);

  const probeHasKey = async (tx: KeyTx): Promise<boolean> => {
    const key = await deps.readKey(tx);

    return key !== null;
  };

  return {
    description:
      'Searches the web and returns hits, each with its link ID, title, url and snippet, and the day the page was made or last changed when the index knows it. Use it to find pages about a question before you answer from them. To read a hit in full, pass its link ID, such as L12, as linkID to web.fetch.',
    input: searchInput,
    content: [],
    output: searchOutput,
    refusal: searchRefusal,
    describeRefusal: describeSearchRefusal,
    recordsUse: [WEB_KINDS.searched],
    isOffered: probeHasKey,
    check: async (_input, tx) => {
      const key = await deps.readKey(tx);

      if (key === null) {
        return refuse({ kind: 'no-key' as const });
      }

      const day = await readSearchDay(tx, deps.readZone);

      if (day.count >= settings.searchesADay) {
        return refuse({ kind: 'day-used' as const, today: day.date, startsAgain: day.nextDate });
      }

      const room = await paid.readRoom(tx.wired, search.dollars);

      return room.kind === 'room' ? undefined : refuse({ ...room, today: day.date });
    },
    impact: () => ({
      ...NOTHING_REACHED,
      destinations: [{ kind: 'host', id: place.host }],
      contacts: [place.origin],
      price: search.dollars,
    }),
    describe: (input) => ({
      sentence: `Search the web for ${input.query}`,
      fields: [
        { label: 'Query', value: input.query },
        ...(input.sites === undefined ? [] : [{ label: 'Sites', value: input.sites.join(', ') }]),
        ...(input.freshness === undefined
          ? []
          : [{ label: 'Changed within', value: `a ${input.freshness}` }]),
      ],
    }),
    apply: async (tx, input) => {
      const transcript = await deps.readTranscript(tx.wired, tx.action);
      const day = await readSearchDay(tx, deps.readZone);

      if (transcript === null) {
        return refuse({ kind: 'started-afresh' as const });
      }

      // Another search can have taken the last one of the day since the check.
      if (day.count >= settings.searchesADay) {
        return refuse({ kind: 'day-used' as const, today: day.date, startsAgain: day.nextDate });
      }

      const room = await paid.charge(tx.wired, { key: tx.action.id, dollars: search.dollars });

      if (room.kind === 'no-room') {
        return refuse({ ...room, today: day.date });
      }

      await tx.append({
        kind: WEB_KINDS.searched,
        subject: tx.newSubject(SEARCH_SUBJECT_TYPE),
        clear: { date: day.date },
      });

      return tx.send({
        query: input.query,
        limit: input.limit ?? USUAL_HITS,
        sites: input.sites ?? [],
        freshness: input.freshness ?? null,
        cause: tx.action.cause.map((subject) => ({ type: subject.type, id: subject.id })),
        transcriptID: transcript.id,
        actionID: tx.action.id,
      });
    },
    send: {
      intent: searchIntent,
      retry: { kind: 'repeatable' },
      waitMs: SEARCH_WAIT_MS,
      attempt: (intent, context) =>
        readSearchHits(
          {
            clock: deps.clock,
            search,
            settings,
            readKey: (from) => from.read((tx) => deps.readKey(tx)),
          },
          intent,
          context,
        ),
      record: async (tx, intent, outcome) => {
        const end = outcome.kind === 'done' ? outcome.sent : null;

        const mayBeBilled =
          end === null ? outcome.kind === 'done' || outcome.mayHaveGone === true : end.mayBeBilled;

        await paid.settle(tx.wired, intent.actionID, mayBeBilled);

        return end === null ? undefined : writeSearchEnd(deps, tx, intent, end);
      },
    },
  };
}

function toProviderPlace(address: string): { readonly host: string; readonly origin: string } {
  const parsed = parsePageAddress(address);

  if (parsed.kind === 'invalid') {
    throw new Error(`the address of the search provider can't be used: ${parsed.reason}`);
  }

  return { host: parsed.address.host, origin: new URL(parsed.address.href).origin };
}

async function writeSearchEnd(
  deps: Pick<SearchOperationDeps, 'readTranscript'>,
  tx: WriteTx<WebScope>,
  intent: SearchIntent,
  end: SearchEnd,
) {
  const reply = end.reply;

  if (reply.kind !== 'hits') {
    return refuse(
      match(reply)
        .returnType<SearchRefusal>()
        .with({ kind: 'rate-limited' }, (told) => ({ kind: told.kind, detail: told.detail }))
        .with({ kind: 'unreadable' }, (told) => ({ kind: 'failed', detail: told.detail }))
        .otherwise((told) => told),
    );
  }

  const transcript = await deps.readTranscript(tx.wired, { cause: intent.cause });

  if (transcript?.id !== intent.transcriptID) {
    return refuse({ kind: 'started-afresh' as const });
  }

  const numbers = await writeLinkNumbers(
    tx,
    intent.transcriptID,
    reply.hits.map((hit) => hit.url),
  );

  return done({ hits: reply.hits.flatMap((hit) => buildHit(hit, numbers.get(hit.url))) });
}

const dateSchema = z.iso.date();

function buildHit(hit: FoundHit, number: number | undefined): SearchOutput['hits'] {
  const date = dateSchema.safeParse(hit.date);

  return number === undefined
    ? []
    : [
        {
          linkID: `L${String(number)}`,
          title: escapeLinkTags(hit.title),
          url: hit.url,
          snippet: hit.snippet === null ? null : escapeLinkTags(hit.snippet),
          ...(date.success ? { date: date.data } : {}),
        },
      ];
}
