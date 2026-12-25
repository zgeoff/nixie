import { defineFeature, done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';

export interface TestWeb {
  // where each address redirects; an address with no entry is a page
  readonly moves: ReadonlyMap<string, string>;

  // each address the feature contacted, in order
  readonly contacted: string[];
}

type Fetched =
  | { readonly kind: 'page'; readonly url: string }
  | { readonly kind: 'blocked'; readonly url: string; readonly reason: string }
  | { readonly kind: 'moved'; readonly url: string };

const blocked = z.object({ kind: z.literal('blocked'), url: z.string(), reason: z.string() });
const moved = z.object({ kind: z.literal('moved'), url: z.string() });

// A web fetch that follows a redirect only where the policy allows the new site.
export function buildTestFetch(web: TestWeb) {
  const kit = defineFeature<object>()({ name: 'web', subjects: {}, migrations: [] });

  const open = kit.operation({
    description: 'Opens a page and returns the address it ended at.',
    input: z.object({ url: z.string() }),
    output: z.object({ url: z.string() }),
    refusal: z.discriminatedUnion('kind', [blocked, moved]),
    describeRefusal: () => 'The page redirects to a site nixie did not open.',
    impact: (input) => ({
      changesData: false,
      undoable: true,
      destinations: [{ kind: 'host', id: new URL(input.url).host }],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Open ${input.url}.`, fields: [] }),
    apply: (tx, input) => tx.send({ url: input.url }),
    send: {
      intent: z.object({ url: z.string() }),
      retry: { kind: 'repeatable' },
      waitMs: 5000,
      attempt: async (intent, context): Promise<Fetched> => {
        let url = intent.url;

        for (;;) {
          web.contacted.push(url);

          const next = web.moves.get(url);

          if (next === undefined) {
            return { kind: 'page', url };
          }

          const ruling = await context.checkDestination({ kind: 'host', id: new URL(next).host });

          if (ruling.kind === 'deny') {
            return { kind: 'blocked', url: next, reason: ruling.reason };
          }

          if (ruling.kind === 'ask') {
            return { kind: 'moved', url: next };
          }

          url = next;
        }
      },
      record: (_tx, _intent, outcome) => {
        if (outcome.kind !== 'done' || outcome.sent === null) {
          return Promise.resolve();
        }

        const answer = match(outcome.sent)
          .with({ kind: 'page' }, (page) => done({ url: page.url }))
          .with({ kind: 'blocked' }, { kind: 'moved' }, (stopped) => refuse(stopped))
          .exhaustive();

        return Promise.resolve(answer);
      },
    },
  });

  return kit.feature({ operations: { 'web.open': open } });
}
