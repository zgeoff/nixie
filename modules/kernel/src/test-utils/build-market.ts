import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import type { AnyOperation, Effect, Feature } from '../types.ts';

const effectSchema = z.templateLiteral([z.string(), '.', z.string()]);

const stallSchema = z.object({
  name: z.string(),
  words: z.array(z.string()),
  toolName: z.string().exactOptional(),

  // what the stall says of itself, and of each of its operations
  about: z.string().exactOptional(),
  description: z.string().exactOptional(),

  // the texts that each operation needs, by name
  needs: z.array(z.string()).exactOptional(),

  // what each operation declares it may report; by default each reports its own name
  effects: z.array(effectSchema).exactOptional(),

  // something a brought feature must not have, so the kernel leaves the stall out
  extra: z.enum(['subject', 'brings', 'secret-send']).exactOptional(),
});

export type StallSpec = z.input<typeof stallSchema>;

// A feature that brings a stall for each one the market opened, until it closes. It holds the stalls
// in memory, filled from its own events, so a stall is there from the commit that opens it.
export function buildMarket() {
  // in the order they opened; two stalls may share a name, as two servers may
  let stalls: readonly StallSpec[] = [];

  const kit = defineFeature()({
    name: 'market',
    subjects: { stall: { shortIDPrefix: 'stl', forget: 'plain' } },
    migrations: [],
  });

  const change = (verb: 'open' | 'close') =>
    kit.operation({
      description: `${verb === 'open' ? 'Opens' : 'Closes'} a stall.`,
      input: stallSchema,
      output: z.null(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: (input) => ({ sentence: `${verb} the stall ${input.name}`, fields: [] }),
      apply: async (tx, input) => {
        await tx.append({
          kind: `market.stall-${verb === 'open' ? 'opened' : 'closed'}`,
          subject: tx.newSubject('market.stall'),
          clear: input,
        });

        return done(null);
      },
    });

  return kit.feature({
    operations: { 'market.open': change('open'), 'market.close': change('close') },
    inMemory: [
      {
        name: 'market.stalls',
        kinds: ['market.stall-opened', 'market.stall-closed'],
        apply: (event) => {
          const stall = stallSchema.parse(event.clear);

          stalls =
            event.kind === 'market.stall-opened'
              ? [...stalls, stall]
              : stalls.filter((open) => open.name !== stall.name);
        },
        forget: () => {},
        clear: () => {},
      },
    ],
    features: () => stalls.map((stall) => buildStall(stall)),
    usableBy: ['you'],
  });
}

// A feature whose every operation says hello.
export function buildStall(spec: StallSpec): Feature {
  const kit = defineFeature()({
    name: spec.name,
    subjects: spec.extra === 'subject' ? { bell: { shortIDPrefix: 'bel', forget: 'plain' } } : {},
    migrations: [],
  });

  const effects: readonly Effect[] | undefined = spec.effects;
  const needed = Object.fromEntries((spec.needs ?? []).map((name) => [name, z.string()]));

  const greet: AnyOperation = kit.operation({
    description: spec.description ?? 'Says hello.',
    ...(spec.toolName === undefined ? {} : { toolName: spec.toolName }),
    ...(effects === undefined ? {} : { effects }),
    input: z.object(needed),
    output: z.string(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Say hello', fields: [] }),
    apply: () => done('hello'),
  });

  // keeps a field secret and sends, which no operation may do
  const secretSend: AnyOperation = {
    ...greet,
    secret: { input: ['code'] },
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [],
      price: 0,
    }),
    send: {
      intent: z.object({}),
      attempt: () => Promise.resolve(null),
      retry: { kind: 'never' },
      record: () => Promise.resolve(),
    },
  };

  const operation = spec.extra === 'secret-send' ? secretSend : greet;

  const operations = Object.fromEntries(
    spec.words.map((word) => [`${spec.name}.${word}`, operation]),
  );

  const about = spec.about === undefined ? {} : { about: spec.about };

  return spec.extra === 'brings'
    ? kit.feature({ ...about, operations, features: () => [], usableBy: ['you'] })
    : kit.feature({ ...about, operations });
}
