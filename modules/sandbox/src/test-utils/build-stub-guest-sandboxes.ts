import { join } from 'node:path';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import { memoryKillsPath } from '../process/memory-kills-path';
import { parseMemoryKillsFile } from '../process/parse-memory-kills-file';
import { requireSandboxSpec } from '../process/require-sandbox-spec';
import { createSandboxID } from '../sandbox/create-sandbox-id';
import { testStepObservers } from '../sandbox/test-step-observers';
import type {
  FileSpec,
  GuestHome,
  MemoryKillRead,
  Sandbox,
  SandboxAdapter,
  SandboxKind,
  SandboxRecorder,
  SandboxSpec,
} from '../types';
import type { StubGuestDisk } from './build-stub-guest-disk';
import { buildStubGuestDisk } from './build-stub-guest-disk';
import type { StubGuestReply } from './run-stub-guest-turn';
import { runStubGuestTurn } from './run-stub-guest-turn';
import { startStubComputer } from './start-stub-computer';
import { startStubGuest } from './start-stub-guest';

export interface StubTurn {
  readonly type: 'turn';
  readonly tools: { readonly token: string };
  readonly profile: LoopTurnProfile;
  readonly systemPrompt: string;
  readonly input: readonly { readonly text: string }[];
}

export interface StubGuestSandboxesOptions {
  readonly recorder: SandboxRecorder;

  readonly onResult?: (name: string, result: string) => void;

  readonly countTokens: (text: string) => number;

  readonly hostRoot?: string;
}

export interface ReceivedFrame {
  readonly sandboxID: string;
  readonly owner: string;
  readonly frame: StubTurn;
  readonly deferred: readonly string[];
}

export interface StubGuestSandboxes {
  readonly adapter: SandboxAdapter;

  readonly received: readonly ReceivedFrame[];
  readonly turns: readonly StubTurn[];

  readonly readSandboxIDs: () => readonly string[];

  readonly addReplies: (...replies: readonly StubGuestReply[]) => void;

  // A sandbox of the kind takes these before the shared replies, so a test that runs the
  // conversation and a worker at once knows which one gets each reply.
  readonly addKindReplies: (kind: SandboxKind, ...replies: readonly StubGuestReply[]) => void;

  readonly setContextSize: (tokens: number) => void;

  readonly collectFilesWithText: (text: string) => readonly string[];

  readonly failCopyOut: (owner: string, reason: string) => void;

  readonly failSleep: (owner: string, reason: string) => void;

  readonly failNextDestroy: (owner: string, reason: string) => void;
}

const adapterID = 'stub-guest';

interface SandboxState {
  readonly owner: string;
  readonly disk: StubGuestDisk;
  isAsleep: boolean;
  copyOutFailure: string | null;
}

interface StubState {
  readonly options: StubGuestSandboxesOptions;
  readonly sandboxes: Map<string, SandboxState>;
  readonly received: ReceivedFrame[];
  readonly turns: StubTurn[];
  readonly replies: StubGuestReply[];
  readonly kindReplies: Map<SandboxKind, StubGuestReply[]>;
  readonly sleepFailures: Map<string, string>;
  readonly destroyFailures: Map<string, string>;
  contextSize: number | null;
}

export function buildStubGuestSandboxes(options: StubGuestSandboxesOptions): StubGuestSandboxes {
  const state: StubState = {
    options,
    sandboxes: new Map(),
    received: [],
    turns: [],
    replies: [],
    kindReplies: new Map(),
    sleepFailures: new Map(),
    destroyFailures: new Map(),
    contextSize: null,
  };

  return {
    adapter: {
      id: adapterID,
      create: (spec) => createSandbox(state, spec),
      read: async (id) => {
        const row = await options.recorder.readRow(adapterID, id);

        return row === null
          ? null
          : buildSandbox(state, row.sandboxID, row.spec, registerSandboxState(state, row));
      },
      list: async (owner) => {
        const rows = await options.recorder.list(adapterID, owner);

        return rows.map((row) =>
          buildSandbox(state, row.sandboxID, row.spec, registerSandboxState(state, row)),
        );
      },
      probeSecret: () => Promise.resolve(true),
      addSecret: () => Promise.resolve(),
      removeSecret: () => Promise.resolve(),
      addImage: () => Promise.resolve(),
      checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
    },
    received: state.received,
    turns: state.turns,
    readSandboxIDs: () => [...state.sandboxes.keys()],
    addReplies: (...replies) => {
      state.replies.push(...replies);
    },
    addKindReplies: (kind, ...replies) => {
      const queue = state.kindReplies.get(kind) ?? [];

      queue.push(...replies);
      state.kindReplies.set(kind, queue);
    },
    setContextSize: (tokens) => {
      state.contextSize = tokens;
    },
    collectFilesWithText: (text) =>
      [...state.sandboxes.values()].flatMap((own) =>
        [...own.disk.files]
          .filter(([, content]) => new TextDecoder().decode(content).includes(text))
          .map(([path]) => path),
      ),
    failCopyOut: (owner, reason) => {
      for (const own of collectOwned(state, owner)) {
        own.copyOutFailure = reason;
      }
    },
    failSleep: (owner, reason) => {
      state.sleepFailures.set(owner, reason);
    },
    failNextDestroy: (owner, reason) => {
      state.destroyFailures.set(owner, reason);
    },
  };
}

async function createSandbox(state: StubState, spec: SandboxSpec): Promise<Sandbox> {
  requireSandboxSpec(spec);

  const id = createSandboxID();

  await state.options.recorder.write({ event: 'created', sandboxID: id, adapter: adapterID, spec });

  for (const grant of spec.grants) {
    await state.options.recorder.write({
      event: 'granted',
      sandboxID: id,
      secret: grant.secret,
      host: grant.host,
    });
  }

  return buildSandbox(state, id, spec, registerSandboxState(state, { sandboxID: id, spec }));
}

function buildSandbox(state: StubState, id: string, spec: SandboxSpec, own: SandboxState): Sandbox {
  let token = '';

  testStepObservers.set(spec, {
    onStep: (value) => {
      token = value;
    },
    onResult: (name, result) => {
      state.options.onResult?.(name, result);
    },
  });

  const requireAwake = () => {
    if (own.isAsleep) {
      return Promise.reject(new Error(`sandbox ${id} is asleep`));
    }

    return Promise.resolve();
  };

  return {
    id,
    spec,
    exec: () => Promise.reject(new Error('the stub sandbox runs no command')),
    spawn: async () => {
      await requireAwake();

      if (spec.kind === 'computer') {
        return startStubComputer(() => ({
          kind: 'failed',
          ok: false,
          reason: 'failed',
          message: 'the stub computer answers no request',
        }));
      }

      return startStubGuest((request) => {
        const messages = request.input.messages;

        if (messages.at(-1)?.role !== 'result') {
          const blocks = messages
            .slice(messages.findLastIndex((message) => message.role === 'assistant') + 1)
            .flatMap((message) =>
              message.role === 'user'
                ? [
                    {
                      text: message.content
                        .map((block) => (block.type === 'text' ? block.text : ''))
                        .join('\n'),
                    },
                  ]
                : [],
            );

          const frame: StubTurn = {
            type: 'turn',
            input: [{ text: blocks.map((block) => block.text).join('\n') }],
            systemPrompt: request.input.system,
            profile: request.profile,
            tools: { token },
          };

          state.received.push({
            owner: spec.owner,
            sandboxID: id,
            frame,
            deferred: request.input.tools
              .filter((tool) => tool.isDeferred === true)
              .map((tool) => tool.name),
          });

          state.turns.push(frame);
        }

        const size = state.contextSize;

        state.contextSize = null;

        const reply = state.kindReplies.get(spec.kind)?.shift() ??
          state.replies.shift() ?? { text: 'Hello.' };

        return runStubGuestTurn(request, reply, size);
      });
    },
    copyIn: (files) => {
      for (const file of files) {
        own.disk.files.set(file.path, file.content);
      }

      return Promise.resolve();
    },
    copyOut: (paths) => {
      if (own.copyOutFailure !== null) {
        return Promise.reject(new Error(own.copyOutFailure));
      }

      return Promise.all(paths.map((path) => readFile(own.disk, path)));
    },
    resolveHome: (env) => Promise.try(() => resolveHome(state.options.hostRoot, id, env)),

    readFilePaths: async (directory, options) => {
      await requireAwake();

      return collectDiskPaths(own.disk, directory, options?.maxDepth ?? Number.POSITIVE_INFINITY);
    },
    applyMove: async (from, to) => {
      await requireAwake();

      applyMove(own.disk, from, to);
    },
    toolRoute: () => Promise.resolve({ url: 'http://127.0.0.1:8901' }),
    suspension: {
      kind: 'memory',
      sleep: async () => {
        const failure = state.sleepFailures.get(own.owner);

        if (failure !== undefined) {
          throw new Error(failure);
        }

        own.isAsleep = true;

        await state.options.recorder.write({ event: 'slept', sandboxID: id });
      },
      wake: async () => {
        own.isAsleep = false;

        await state.options.recorder.write({ event: 'woken', sandboxID: id });
      },
    },
    readMemoryKills: (signal) => {
      if (signal?.aborted === true || !state.sandboxes.has(id)) {
        return Promise.resolve({ kind: 'failed' });
      }

      const bytes = own.disk.files.get(memoryKillsPath);

      const read: MemoryKillRead =
        bytes === undefined
          ? { kind: 'count', kills: 0 }
          : parseMemoryKillsFile(new TextDecoder().decode(bytes));

      return Promise.resolve(read);
    },
    destroy: async () => {
      const failure = state.destroyFailures.get(own.owner);

      if (failure !== undefined) {
        state.destroyFailures.delete(own.owner);
        throw new Error(failure);
      }

      state.sandboxes.delete(id);

      await state.options.recorder.write({
        event: 'destroyed',
        sandboxID: id,
        reason: 'destroyed',
      });
    },
    isRetired: false,
  };
}

function readFile(disk: StubGuestDisk, path: string): Promise<FileSpec> {
  const content = disk.files.get(path);

  return content === undefined
    ? Promise.reject(new Error(`ENOENT: no such file or directory, open '${path}'`))
    : Promise.resolve({ path, content });
}

function resolveHome(
  hostRoot: string | undefined,
  id: string,
  env: Readonly<Record<string, string>>,
): GuestHome {
  const home = findGuestHome(hostRoot, id, env);

  if (home === null) {
    throw new Error('the guest command sets no HOME');
  }

  return home;
}

function findGuestHome(
  hostRoot: string | undefined,
  id: string,
  env: Readonly<Record<string, string>>,
): GuestHome | null {
  const home = env['HOME'];

  if (home !== undefined) {
    return { copyPath: home, ownPath: home };
  }

  return hostRoot === undefined ? null : { copyPath: '/', ownPath: join(hostRoot, id) };
}

function collectDiskPaths(
  disk: StubGuestDisk,
  directory: string,
  maxDepth: number,
): readonly string[] {
  const prefix = join(directory, '/');

  return [...disk.files.keys()]
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice(prefix.length))
    .filter((path) => path.split('/').length <= maxDepth);
}

function applyMove(disk: StubGuestDisk, from: string, to: string): void {
  const content = disk.files.get(from);

  if (content === undefined) {
    throw new Error(`ENOENT: no such file or directory, rename '${from}' -> '${to}'`);
  }

  if ([...disk.files.keys()].some((path) => path.startsWith(`${to}/`))) {
    throw new Error(`EISDIR: illegal operation on a directory, rename '${from}' -> '${to}'`);
  }

  disk.files.delete(from);
  disk.files.set(to, content);
}

interface SandboxRow {
  readonly sandboxID: string;
  readonly spec: SandboxSpec;
}

function registerSandboxState(state: StubState, row: SandboxRow): SandboxState {
  const registered = state.sandboxes.get(row.sandboxID);

  if (registered !== undefined) {
    return registered;
  }

  const own = {
    owner: row.spec.owner,
    disk: buildStubGuestDisk(),
    isAsleep: false,
    copyOutFailure: null,
  };

  state.sandboxes.set(row.sandboxID, own);

  return own;
}

function collectOwned(state: StubState, owner: string): readonly SandboxState[] {
  return [...state.sandboxes.values()].filter((own) => own.owner === owner);
}
