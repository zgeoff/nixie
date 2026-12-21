import type { ExecResult, RunSpec, RuntimeSpec } from '@heynixie/sandbox';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { FakeRuntime, RuntimeMoment } from '@heynixie/sandboxes/test-utils';

// What a fake program printed and wrote, from the program text and the files copied in.
export interface FakeRun {
  readonly stdout?: string;
  readonly stderr?: string;

  // each file written under out/, by its path below the work folder, such as "out/a.csv"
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

  const fake: FakeCodeRuntime = Object.assign(createFakeRuntime(), records);

  fake.exec = (command, files) => Promise.resolve(runFakeCommand(command, files, program));
  fake.at = (moment, id) => recordMoment(fake, moment, id);

  return fake;
}

const WORK = '/work/';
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
    }
  }

  const ran = program(files.get(programPath) ?? '', inputs);

  for (const [path, text] of Object.entries(ran.writes ?? {})) {
    files.set(`${WORK}${path}`, text);
  }

  return buildExit(ran.stdout ?? '', ran.stderr ?? '');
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
