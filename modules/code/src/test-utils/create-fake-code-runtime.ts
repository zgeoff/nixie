import type { ExecResult, Guest, RunSpec, RuntimeSpec } from '@heynixie/sandbox';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { FakeRuntime, RuntimeMoment } from '@heynixie/sandboxes/test-utils';

// What a fake program printed and wrote, from the program text and the files copied in.
export interface FakeRun {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;

  // Each file written under out/, by its path below the work folder, such as "out/a.csv". One that
  // starts with "base64:" copies out as the bytes it encodes, because a fake sandbox holds text.
  readonly writes?: Readonly<Record<string, string>>;
}

export type FakeProgram = (program: string, files: ReadonlyMap<string, string>) => FakeRun;

interface MadeSandbox {
  readonly id: string;
  readonly spec: RuntimeSpec;
  readonly hasAnswer: boolean;
}

export interface FakeCodeRuntime extends FakeRuntime {
  // each sandbox the runtime made, and the ID of each one it destroyed, in order
  readonly made: MadeSandbox[];
  readonly destroyed: string[];

  // while held, each create waits for its resolver here
  readonly gate: { isHeld: boolean; readonly waiting: PromiseWithResolvers<void>[] };
}

// The sandboxes service's fake runtime, whose sandboxes run a program by calling the test's fake,
// so a test of the code feature needs no Docker. A test that sets its own at hook stops the record
// of what was made and destroyed.
export function createFakeCodeRuntime(program: FakeProgram): FakeCodeRuntime {
  const records: Pick<FakeCodeRuntime, 'made' | 'destroyed' | 'gate'> = {
    made: [],
    destroyed: [],
    gate: { isHeld: false, waiting: [] },
  };

  const base = createFakeRuntime();
  const runtime = base.runtime;

  const fake: FakeCodeRuntime = Object.assign(base, records, {
    runtime: {
      ...runtime,
      create: async (...args: Parameters<typeof runtime.create>) => {
        const guest = await runtime.create(...args);

        return toBytesGuest(guest);
      },
    },
  });

  fake.exec = (command, files) => Promise.resolve(runFakeCommand(command, files, program));
  fake.at = (moment, id) => recordMoment(fake, moment, id);

  return fake;
}

const ENCODED = 'base64:';

function toBytesGuest(guest: Guest): Guest {
  return {
    ...guest,
    copyOut: async (paths) => {
      const files = await guest.copyOut(paths);

      return files.map((file) => {
        const text = new TextDecoder().decode(file.content);

        return text.startsWith(ENCODED)
          ? { path: file.path, content: Uint8Array.fromBase64(text.slice(ENCODED.length)) }
          : file;
      });
    },
  };
}

const WORK = '/work/';
const SKILLS = '/skills/';
const PROGRAM_FOLDER = '/opt/nixie/';

function runFakeCommand(
  command: RunSpec,
  files: Map<string, string>,
  program: FakeProgram,
): ExecResult {
  if (command.argv[0] === 'find') {
    const listing = [...files]
      .filter(([path]) => path.startsWith(`${WORK}out/`))
      .map(([path, text]) => `${String(Buffer.byteLength(text))} ${path.slice(WORK.length + 4)}\0`)
      .join('');

    return buildExit(listing, '');
  }

  const programPath = command.argv.find((arg) => arg.startsWith(PROGRAM_FOLDER));

  if (programPath === undefined) {
    return buildExit('', '');
  }

  const inputs = new Map<string, string>();

  for (const [path, text] of files) {
    if (path.startsWith(WORK)) {
      inputs.set(path.slice(WORK.length), text);
    } else if (path.startsWith(SKILLS)) {
      inputs.set(path, text);
    }
  }

  const ran = program(files.get(programPath) ?? '', inputs);

  for (const [path, text] of Object.entries(ran.writes ?? {})) {
    files.set(`${WORK}${path}`, text);
  }

  return { ...buildExit(ran.stdout ?? '', ran.stderr ?? ''), code: ran.exitCode ?? 0 };
}

function buildExit(stdout: string, stderr: string): ExecResult {
  const encoder = new TextEncoder();

  const out = encoder.encode(stdout);
  const err = encoder.encode(stderr);

  return {
    code: 0,
    signal: null,
    stdout: { bytes: out, totalBytes: out.byteLength, isCut: false },
    stderr: { bytes: err, totalBytes: err.byteLength, isCut: false },
    durationMs: 0,
  };
}

async function recordMoment(fake: FakeCodeRuntime, moment: RuntimeMoment, id: string) {
  if (moment === 'create' && fake.gate.isHeld) {
    const waited = Promise.withResolvers<void>();

    fake.gate.waiting.push(waited);

    await waited.promise;
  }

  const held = fake.held.get(id);

  if (moment === 'created' && held !== undefined) {
    fake.made.push({ id, spec: held.spec, hasAnswer: held.answer !== null });
  }

  if (moment === 'destroyed') {
    fake.destroyed.push(id);
  }
}
