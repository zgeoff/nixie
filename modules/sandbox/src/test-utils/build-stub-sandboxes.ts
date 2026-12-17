import { join } from 'node:path';
import { testStepObservers } from '../sandbox/test-step-observers';
import type {
  FileSpec,
  MemoryKillRead,
  Sandbox,
  SandboxAdapter,
  SandboxSpec,
  SecretSpec,
} from '../types';
import type { StubTurn } from './build-stub-guest-sandboxes';
import { runStubGuestTurn } from './run-stub-guest-turn';
import { startStubGuest } from './start-stub-guest';

type Reply = () => { reply: string } | Promise<{ reply: string }>;

export interface StubSandboxes {
  readonly turns: readonly StubTurn[];
  readonly setGuestScript: (reply: Reply) => void;
  readonly adapter: SandboxAdapter;
  readonly secrets: readonly SecretSpec[];
  readonly removedSecrets: readonly string[];
  readonly created: readonly SandboxSpec[];
  readonly destroyed: readonly string[];

  // makes every later destroy reject, or restores it with null
  readonly setDestroyError: (error: Error | null) => void;

  // gives every sandbox this memory kill count, or no count with null, as a runtime that keeps none
  readonly setMemoryKills: (kills: number | null) => void;
}

interface StubState {
  readonly turns: StubTurn[];
  reply: Reply;
  readonly secrets: SecretSpec[];
  readonly removedSecrets: string[];
  readonly created: SandboxSpec[];
  readonly destroyed: string[];
  readonly sandboxes: Sandbox[];
  destroyError: Error | null;
  memoryKills: number | null;
}

export function buildStubSandboxes(): StubSandboxes {
  const state: StubState = {
    turns: [],
    reply: () => ({ reply: 'Hello.' }),
    secrets: [],
    removedSecrets: [],
    created: [],
    destroyed: [],
    sandboxes: [],
    destroyError: null,
    memoryKills: null,
  };

  const buildSandbox = (spec: SandboxSpec): Sandbox => buildStubSandbox(spec, buildHooks(state));

  return {
    adapter: {
      id: 'stub',
      create: (spec) => {
        const sandbox = buildSandbox(spec);

        state.created.push(spec);
        state.sandboxes.push(sandbox);

        return Promise.resolve(sandbox);
      },
      read: (id) => Promise.resolve(getLive(state, (sandbox) => sandbox.id === id)[0] ?? null),
      list: (owner) => Promise.resolve(getLive(state, (sandbox) => sandbox.spec.owner === owner)),
      probeSecret: (name) => Promise.resolve(state.secrets.some((secret) => secret.name === name)),
      addSecret: (secret) => {
        state.secrets.push(secret);

        return Promise.resolve();
      },
      removeSecret: (name) => {
        state.removedSecrets.push(name);

        return Promise.resolve();
      },
      addImage: () => Promise.resolve(),
      checkRuntime: () => Promise.resolve({ isReady: true, reason: null }),
    },
    turns: state.turns,
    setGuestScript: (reply) => {
      state.reply = reply;
    },
    secrets: state.secrets,
    removedSecrets: state.removedSecrets,
    created: state.created,
    destroyed: state.destroyed,
    setDestroyError: (error) => {
      state.destroyError = error;
    },
    setMemoryKills: (kills) => {
      state.memoryKills = kills;
    },
  };
}

interface StubSandboxHooks {
  readonly answer: (turn: StubTurn) => ReturnType<Reply>;
  readonly onDestroy: (id: string) => Promise<void>;
  readonly isDestroyed: (id: string) => boolean;
  readonly readMemoryKills: () => Promise<MemoryKillRead>;
}

function buildStubSandbox(spec: SandboxSpec, hooks: StubSandboxHooks): Sandbox {
  const id = crypto.randomUUID();
  let token = '';

  testStepObservers.set(spec, {
    onStep: (value) => {
      token = value;
    },
    onResult: () => {},
  });

  return {
    id,
    spec,
    exec: requireSpawnOnly,
    spawn: () =>
      Promise.resolve(
        startStubGuest(async (request) => {
          const messages = request.input.messages;

          const blocks = messages
            .slice(messages.findLastIndex((message) => message.role === 'assistant') + 1)
            .flatMap((message) =>
              message.role === 'user'
                ? [
                    {
                      text: message.content
                        .map((block) => (block.type === 'text' ? block.text : ''))
                        .join('\n\n'),
                    },
                  ]
                : [],
            );

          const [first, second, ...rest] = blocks;

          const input =
            first?.text.startsWith('<system-message type="status"') === true && second !== undefined
              ? [{ text: [first.text, second.text].join('\n\n') }, ...rest]
              : blocks;

          const value = await hooks.answer({
            type: 'turn',
            input,
            systemPrompt: request.input.system,
            profile: request.profile,
            tools: { token },
          });

          return runStubGuestTurn(request, { text: value.reply }, null);
        }),
      ),
    ...buildStubFileOps(id, hooks),
    toolRoute: () => Promise.resolve({ url: 'http://127.0.0.1:8901' }),
    suspension: { kind: 'none' },
    readMemoryKills: hooks.readMemoryKills,
    isRetired: false,
    destroy: () => hooks.onDestroy(id),
  };
}

function requireSpawnOnly(): Promise<never> {
  return Promise.reject(new Error('the stub sandbox only spawns the guest'));
}

// A stub sandbox keeps its files in memory, and refuses every file call once it is destroyed, so a
// test sees a copy that ran after the destroy.
function buildStubFileOps(
  id: string,
  hooks: StubSandboxHooks,
): Pick<Sandbox, 'copyIn' | 'copyOut' | 'resolveHome' | 'readFilePaths' | 'applyMove'> {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();

  const requireLive = (): void => {
    if (hooks.isDestroyed(id)) {
      throw new Error(`the stub sandbox ${id} is destroyed`);
    }
  };

  return {
    copyIn: (specs) =>
      Promise.try(() => {
        requireLive();

        for (const spec of specs) {
          files.set(spec.path, spec.content);
        }
      }),
    copyOut: (paths) =>
      Promise.try(() => {
        requireLive();

        return paths.map((path): FileSpec => {
          const content = files.get(path);

          if (content === undefined) {
            throw new Error(`ENOENT: no such file or directory, open '${path}'`);
          }

          return { path, content };
        });
      }),
    resolveHome: () =>
      Promise.try(() => {
        requireLive();

        return { copyPath: '/home/nixie', ownPath: '/home/nixie' };
      }),
    readFilePaths: (directory, options) =>
      Promise.try(() => {
        requireLive();

        const prefix = join(directory, '/');

        return [...files.keys()]
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length))
          .filter(
            (path) => path.split('/').length <= (options?.maxDepth ?? Number.POSITIVE_INFINITY),
          );
      }),
    applyMove: (from, to) =>
      Promise.try(() => {
        requireLive();

        const content = files.get(from);

        if (content === undefined) {
          throw new Error(`ENOENT: no such file or directory, rename '${from}' -> '${to}'`);
        }

        files.delete(from);
        files.set(to, content);
      }),
  };
}

interface RecordingState {
  readonly turns: StubTurn[];
  readonly reply: Reply;
  readonly destroyed: string[];
  readonly destroyError: Error | null;
  readonly memoryKills: number | null;
}

function buildHooks(state: RecordingState): StubSandboxHooks {
  return {
    answer: (turn) => {
      state.turns.push(turn);

      return state.reply();
    },
    onDestroy: (id) => {
      if (state.destroyError !== null) {
        return Promise.reject(state.destroyError);
      }

      state.destroyed.push(id);

      return Promise.resolve();
    },
    isDestroyed: (id) => state.destroyed.includes(id),
    readMemoryKills: () => {
      const read: MemoryKillRead =
        state.memoryKills === null
          ? { kind: 'unsupported' }
          : { kind: 'count', kills: state.memoryKills };

      return Promise.resolve(read);
    },
  };
}

interface StubSandboxState {
  readonly sandboxes: readonly Sandbox[];
  readonly destroyed: readonly string[];
}

function getLive(
  state: StubSandboxState,
  isMatch: (sandbox: Sandbox) => boolean,
): readonly Sandbox[] {
  return state.sandboxes.filter(
    (sandbox) => !state.destroyed.includes(sandbox.id) && isMatch(sandbox),
  );
}
