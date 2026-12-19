import { defineCapabilities } from '@heynixie/kernel';
import type { OperationsOf } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createMcpFeature } from '../../mcp/test-utils/create-mcp-feature.ts';
import type { EventPage, EventsRequest } from '../../mcp/test-utils/types.ts';
import { createChoresFeature } from './create-chores-feature.ts';
import type { WorkOnChore } from './create-chores-feature.ts';
import { createHomeFeature } from './create-home-feature.ts';
import { createLettersSource } from './create-letters-source.ts';
import type { Letter } from './create-letters-source.ts';
import { createPondSource } from './create-pond-source.ts';
import { createTimeSource } from './create-time-source.ts';

export const DAY_MS = 86_400_000;

// 2031-02-03T00:00Z, a Monday.
export const START_MS = Date.UTC(2031, 1, 3);
export const HOUR_MS = 3_600_000;

export const DAILY = {
  on: 'time.repeats',
  match: { schedule: { repeat: { frequency: 'daily', at: ['09:00'] } } },
};

export const FROST_NORTH = { on: 'garden.frost', match: { bed: 'north' } };

export function buildFrost(eventId: string): EventPage {
  return {
    events: [{ eventId, timestamp: '2031-02-03T00:00:00Z', data: { low: -2 } }],
    cursor: eventId,
    truncated: false,
    hasMore: false,
  };
}

const CREATED = z.object({ choreID: z.string() });

const listedWait = z.object({
  waitID: z.string(),
  on: z.string(),
  shown: z.string().nullable(),
});

const listedChore = z.object({
  choreID: z.string(),
  state: z.string(),
  runs: z.int(),
  running: z.int(),
  when: listedWait.nullable(),
});

const LISTED = z.array(listedChore);

interface RestartOptions {
  readonly withoutLetters: boolean;
}

export const FROST = {
  name: 'frost',
  description: 'Frost is coming to a bed.',
  inputSchema: { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] },
};

type ReachedName =
  | `chores.${'create' | 'change' | 'stop' | 'list'}`
  | 'home.watch'
  | `mcp.${'list' | 'disconnect' | 'watch'}`
  | `time.${'skip' | 'postpone'}`;

interface HostOptions {
  // A fourth source, which nothing else knows of.
  readonly hasPond?: true;
}

export interface Heard {
  readonly threadID: string;
  readonly words: readonly string[];
}

export async function startChoresHost(options: HostOptions = {}) {
  const letters: Letter[] = [];
  const pages: EventPage[] = [];
  const polls: EventsRequest[] = [];
  const heard: Heard[] = [];
  const home: string[] = [];
  const chore: { onStep: WorkOnChore } = { onStep: () => Promise.resolve('over') };

  // What each kind of caller may wait for.
  const allowed = {
    you: (on: string) => on !== '',
    home: (on: string) => on !== 'letters.arrived',
    chores: (on: string) => on.startsWith('time.'),
  };

  const createParts = (withoutLetters: boolean) => {
    const chores = createChoresFeature((words, step) => {
      heard.push({ threadID: step.thread.id, words });

      return chore.onStep(words, step);
    });

    const talk = createHomeFeature((words) => {
      home.push(...words);
    });

    const mcp = createMcpFeature({
      usableBy: ['you'],
      homeThreadID: 'home',
      client: {
        callTool: () => Promise.resolve({ kind: 'complete', text: 'done' }),
        pollEvents: (request) => {
          polls.push(request);

          return Promise.resolve(
            pages.shift() ?? { events: [], cursor: 'c0', truncated: false, hasMore: false },
          );
        },
      },
    });

    const pond = createPondSource();
    const source = createLettersSource({ readLetters: () => letters });

    const features = [
      chores.feature,
      talk.feature,
      mcp,
      createTimeSource(),
      ...(withoutLetters ? [] : [source]),
      ...(options.hasPond === true ? [pond.feature] : []),
    ] as const;

    const capabilities = defineCapabilities<Pick<OperationsOf<typeof features>, ReachedName>>(
      features,
    )({
      'chores.create': ['you', 'home', 'chores'],
      'chores.change': ['you'],
      'chores.stop': ['you'],
      'chores.list': ['you'],
      'home.watch': ['you', 'home'],
      'mcp.list': ['you'],
      'mcp.disconnect': ['you'],
      'mcp.watch': ['you'],
      'time.skip': ['you'],
      'time.postpone': ['you'],
    });

    const threading = threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: capabilities.forKind,
      exchange: { limit: 4, tells: 'home' },
      mayWait: (kind, on) =>
        kind === 'you' || kind === 'home' || kind === 'chores' ? allowed[kind](on) : false,
    });

    return { features, capabilities, pond, talk, services: [threading, timers()], threading };
  };

  const parts = { current: createParts(false) };

  const first = await startTestHost({
    features: parts.current.features,
    services: parts.current.services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    startMs: START_MS,
  });

  const running = { host: first };

  await first.host.writePorts((wired) => parts.current.talk.open(wired));

  const you = () =>
    running.host.host.capability(
      { id: 'owner', label: 'you' },
      parts.current.capabilities.for('you'),
    );

  const act = async (operation: string, input: unknown) => {
    const result = await you().actUnchecked(operation, input);

    return result;
  };

  return {
    letters,
    pages,
    polls,
    heard,
    home,
    chore,
    allowed,
    act,
    clock: first.clock,
    listTriggers: (kind: string) => parts.current.threading.listTriggers(kind),
    pond: () => parts.current.pond,
    host: () => running.host,
    asThread: (kind: 'home' | 'chores', threadID: string) =>
      running.host.host.capability(
        { id: 'assistant', label: '' },
        parts.current.capabilities.for(kind),
        { cause: [{ type: 'threads.thread', id: threadID }] },
      ),
    create: async (input: unknown): Promise<string> => {
      const made = await act('chores.create', input);

      invariant(made.kind === 'done', `nothing was created: ${JSON.stringify(made)}`);

      return CREATED.parse(made.value).choreID;
    },
    list: async () => {
      const listed = await act('chores.list', {});

      invariant(listed.kind === 'done', 'the chores were not listed');

      return LISTED.parse(listed.value);
    },
    listGarden: (hasFrost: boolean) =>
      act('mcp.list', { server: 'garden', tools: [], events: hasFrost ? [FROST] : [] }),

    // Every source looks once, then every thread runs until it has nothing to do.
    pass: async (afterMs = 0) => {
      first.clock.advance(afterMs);

      await running.host.runWorker('timers.due-timers');

      for (const name of ['letters.poll', 'mcp.read-events']) {
        if (
          name !== 'letters.poll' ||
          parts.current.features.some((one) => one.name === 'letters')
        ) {
          await running.host.runWorker(name);
        }
      }

      await running.host.runWorker('threads.chores-1');
      await running.host.runWorker('threads.home-1');
    },
    restart: async (how: RestartOptions) => {
      parts.current = createParts(how.withoutLetters);

      running.host = await running.host.restart(parts.current.features, parts.current.services);
    },
  };
}
