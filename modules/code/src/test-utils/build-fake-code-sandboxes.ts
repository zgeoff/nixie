import type {
  CodeCommand,
  CodeExecResult,
  CodeFile,
  CodeSandbox,
  CodeSandboxSpec,
  CodeSandboxes,
} from '../types.ts';

// What a fake program printed and wrote, from the program text and the files copied in.
export interface FakeRun {
  readonly stdout?: string;
  readonly stderr?: string;

  // each file written under out/, by its path below the work folder, such as "out/a.csv"
  readonly writes?: Readonly<Record<string, string>>;
}

export type FakeProgram = (program: string, files: ReadonlyMap<string, string>) => FakeRun;

export interface FakeCodeSandboxes {
  readonly sandboxes: CodeSandboxes;
  readonly specs: CodeSandboxSpec[];

  // the ID of each sandbox created, and each one destroyed, in order
  readonly created: string[];
  readonly destroyed: string[];

  // while held, each create waits for its resolver here
  readonly gate: { isHeld: boolean; readonly waiting: PromiseWithResolvers<void>[] };
}

// Code sandboxes with no runtime behind them: each keeps its files in memory, and runs a program by
// calling the test's fake, so a test of the code feature needs no Docker.
export function buildFakeCodeSandboxes(program: FakeProgram): FakeCodeSandboxes {
  const fake: FakeCodeSandboxes = {
    specs: [],
    created: [],
    destroyed: [],
    gate: { isHeld: false, waiting: [] },
    sandboxes: {
      create: async (spec) => {
        fake.specs.push(spec);

        if (fake.gate.isHeld) {
          const waited = Promise.withResolvers<void>();

          fake.gate.waiting.push(waited);

          await waited.promise;
        }

        const id = `fake-${String(fake.created.length + 1)}`;

        fake.created.push(id);

        return buildFakeSandbox(id, program, fake.destroyed);
      },
    },
  };

  return fake;
}

function buildFakeSandbox(id: string, program: FakeProgram, destroyed: string[]): CodeSandbox {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();

  return {
    exec: (command) => Promise.resolve(runFakeCommand(command, files, program)),
    copyIn: (copied: readonly CodeFile[]) => {
      for (const entry of copied) {
        files.set(entry.path, entry.content);
      }

      return Promise.resolve();
    },
    copyOut: (paths) =>
      Promise.resolve(
        paths.map((path) => ({ path, content: files.get(path) ?? new Uint8Array(0) })),
      ),
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
    destroy: () => {
      destroyed.push(id);

      return Promise.resolve();
    },
  };
}

const WORK = '/work/';
const PROGRAM_FOLDER = '/opt/nixie/';

function runFakeCommand(
  command: CodeCommand,
  files: Map<string, Uint8Array<ArrayBuffer>>,
  program: FakeProgram,
): CodeExecResult {
  const encoder = new TextEncoder();

  if (command.argv[0] === 'find') {
    const listing = [...files]
      .filter(([path]) => path.startsWith(`${WORK}out/`))
      .map(([path, content]) => `${String(content.byteLength)} ${path.slice(WORK.length + 4)}\0`)
      .join('');

    return buildExit(encoder.encode(listing), new Uint8Array(0));
  }

  const programPath = command.argv.find((arg) => arg.startsWith(PROGRAM_FOLDER));

  if (programPath === undefined) {
    return buildExit(new Uint8Array(0), new Uint8Array(0));
  }

  const decoder = new TextDecoder();
  const inputs = new Map<string, string>();

  for (const [path, content] of files) {
    if (path.startsWith(WORK)) {
      inputs.set(path.slice(WORK.length), decoder.decode(content));
    }
  }

  const ran = program(decoder.decode(files.get(programPath)), inputs);

  for (const [path, text] of Object.entries(ran.writes ?? {})) {
    files.set(`${WORK}${path}`, encoder.encode(text));
  }

  return buildExit(encoder.encode(ran.stdout ?? ''), encoder.encode(ran.stderr ?? ''));
}

function buildExit(
  stdout: Uint8Array<ArrayBuffer>,
  stderr: Uint8Array<ArrayBuffer>,
): CodeExecResult {
  return {
    code: 0,
    signal: null,
    stdout: { bytes: stdout, totalBytes: stdout.byteLength, isCut: false },
    stderr: { bytes: stderr, totalBytes: stderr.byteLength, isCut: false },
  };
}
