import type { AnswerBlock, ModelProvider, ToolSpec } from '@heynixie/agent';
import { defineCapabilities, listOperations } from '@heynixie/kernel';
import type { OperationsOf } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { rules } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { makeMessageWording } from '../../loop/make-message-wording.ts';
import { makeToolSurface } from '../../tools/make-tool-surface.ts';
import { buildBenchFeature } from '../../tools/test-utils/build-bench-feature.ts';
import type { ToolSurfaceOptions } from '../../tools/types.ts';
import { createMcpFeature } from './create-mcp-feature.ts';
import type { EventPage, EventsRequest, ServerTool, ToolReply, ToolRequest } from './types.ts';

export const BED = { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] };

export const SOIL: ServerTool = {
  name: 'soil',
  description: 'Reads how wet a bed is.',
  inputSchema: BED,
  annotations: { readOnlyHint: true },
};

export const DIG: ServerTool = {
  name: 'dig',
  description: 'Digs a bed.',
  inputSchema: BED,
};

export const WATER: ServerTool = {
  name: 'water',
  description: 'Waters a bed.',
  inputSchema: { type: 'object' },
};

// A form that nixie can't check an input against.
export const ODD: ServerTool = {
  name: 'odd',
  description: 'Does something odd.',
  inputSchema: { type: 'object', $ref: '#/nowhere' },
  annotations: { readOnlyHint: true },
};

type ReachedName =
  | 'bench.start'
  | `kernel.${'activity' | 'answer' | 'forget' | 'pause' | 'questions' | 'resume'}`
  | `mcp.${'list' | 'disconnect' | 'watch'}`
  | `rules.${'change' | 'list' | 'test'}`;

const ACTORS = [
  { id: 'owner', label: 'you' },
  { id: 'assistant', label: 'the assistant' },
];

export async function startMcpHost() {
  const answers: (readonly AnswerBlock[])[] = [];
  const specs: (readonly ToolSpec[])[] = [];
  const calls: ToolRequest[] = [];
  const polls: EventsRequest[] = [];
  const pages: EventPage[] = [];

  const server = {
    reply: (request: ToolRequest): Promise<ToolReply> =>
      Promise.resolve({ kind: 'complete', text: request.tool === 'soil' ? 'wet' : 'done' }),
  };

  const provider: ModelProvider = {
    stream: async function* stream(request) {
      specs.push(request.tools);

      const content = answers.shift() ?? [{ type: 'text' as const, text: 'ok' }];

      yield await Promise.resolve({
        kind: 'answer' as const,
        message: {
          role: 'assistant' as const,
          content,
          source: { provider: 'test', api: 'test', model: 'test' },
        },
        stop: content.some((block) => block.type === 'call')
          ? ('calls' as const)
          : ('end' as const),
      });
    },
  };

  const surfaceOptions: ToolSurfaceOptions = {
    gate: null,
    shortIDs: {
      readShortID: () => Promise.resolve(null),
      resolve: () => Promise.resolve(null),
    },
    zone: () => 'UTC',
    collectResultMarks: null,
  };

  // Everything that a start of nixie builds afresh.
  const createParts = () => {
    const mcp = createMcpFeature({
      usableBy: ['you', 'bench'],
      homeThreadID: 'home',
      client: {
        callTool: (request) => {
          calls.push(request);

          return server.reply(request);
        },
        pollEvents: (request) => {
          polls.push(request);

          return Promise.resolve(
            pages.shift() ?? {
              events: [],
              cursor: request.cursor ?? 'c0',
              truncated: false,
              hasMore: false,
            },
          );
        },
      },
    });

    const ruling = rules();

    const bench = buildBenchFeature({
      surface: makeToolSurface(surfaceOptions),
      findModel: () => ({
        provider,
        takes: { contextWindow: 1000, images: null, canLoadTools: false },
      }),
      limits: { tools: (chosen) => ({ type: 'mcp', in: chosen }) },
      onRequest: () => {},
      wordMessage: async (message, threadID) => {
        const assistant = running.testHost.host.capability(
          { id: 'assistant', label: '' },
          parts.current.capabilities.for('bench'),
        );

        const findOperation = (name: string) =>
          assistant.list().find((listing) => listing.operation === name) ?? null;

        const word = makeMessageWording({ surface: surfaceOptions, ownerName: null });

        const worded = await word(message, { threadID, findOperation });

        return worded.text ?? '';
      },
    });

    const features = [ruling.feature, mcp, bench.feature] as const;

    const capabilities = defineCapabilities<Pick<OperationsOf<typeof features>, ReachedName>>(
      features,
    )({
      'bench.start': ['you', 'bench'],
      'kernel.activity': ['you', 'bench'],
      'kernel.answer': ['you'],
      'kernel.forget': ['you'],
      'kernel.pause': ['you'],
      'kernel.questions': ['you'],
      'kernel.resume': ['you'],
      'mcp.list': ['you'],
      'mcp.disconnect': ['you'],
      'mcp.watch': ['you'],
      'rules.change': ['you'],
      'rules.list': ['you'],
      'rules.test': ['you'],
    });

    const service = threads({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: capabilities.forKind,
      exchange: { limit: 4, tells: 'home' },
    });

    return { ruling, bench, service, features, capabilities };
  };

  const parts = { current: createParts() };

  const start = () =>
    startTestHost({
      features: parts.current.features,
      services: [parts.current.service],
      actors: ACTORS,
      policy: (wired, input) =>
        parts.current.ruling.policy({
          you: 'owner',
          operations: () => listOperations(parts.current.features, [parts.current.service]),
          readZone: () => 'UTC',
          isFreshTap: () => false,
          widensAccess: 'ask',
          alwaysAsk: [],
          widenByRule: [],
          presence: 'none',
          latestWordWins: true,
          questionLimitMs: 86_400_000,
        })(wired, input),
      outbox: (wired, notice) => parts.current.service.outbox(wired, notice),
      workers: 'running',
      startMs: Date.UTC(2031, 2, 3),
    });

  const running = { testHost: await start() };

  const getOwner = () =>
    running.testHost.host.capability(
      { id: 'owner', label: 'you' },
      parts.current.capabilities.for('you'),
    );

  const readQuestions = async (state: 'open' | 'answered') => {
    const read = await getOwner().act('kernel.questions', { state });

    invariant(read.kind === 'done', 'the questions were not read');

    return read.value;
  };

  const readActivity = async () => {
    const read = await getOwner().act('kernel.activity', { newestFirst: true });

    invariant(read.kind === 'done', 'activity was not read');

    return read.value.records;
  };

  return {
    answers,
    specs,
    calls,
    polls,
    pages,
    server,
    getOwner,
    readQuestions,
    readActivity,
    get clock() {
      return running.testHost.clock;
    },
    get host() {
      return running.testHost;
    },
    heard: (threadID: string) => parts.current.bench.readHeard(threadID),
    restart: async () => {
      parts.current = createParts();

      running.testHost = await running.testHost.restart(parts.current.features, [
        parts.current.service,
      ]);
    },
    list: async (tools: readonly ServerTool[], name = 'garden') => {
      const listed = await getOwner().act('mcp.list', {
        server: name,
        tools: tools.map((tool) => ({ ...tool, inputSchema: { ...tool.inputSchema } })),
      });

      invariant(listed.kind === 'done', 'the listing was not kept');
    },
    addRule: async (body: RuleBody) => {
      const written = await getOwner().act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', 'the rule was not written');
    },
    answer: async (
      choice: 'approve' | 'reject' | 'happened',
      edits?: { path: string[]; value: string }[],
      seen?: string,
    ) => {
      const [question] = await readQuestions('open');

      invariant(question?.description.kind === 'drawn', 'no question is open');

      return getOwner().act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: seen ?? question.description.version,
        ...(edits === undefined ? {} : { edits }),
      });
    },
  };
}

export const WORK: RuleBody = {
  name: 'work',
  ruling: 'allow',
  effects: ['bench.start', 'kernel.activity'],
};

export function buildEvent(eventId: string, title: string) {
  return { eventId, timestamp: '2031-03-03T00:00:00Z', data: { title } };
}
