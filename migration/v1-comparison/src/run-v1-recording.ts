import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { $ } from 'bun';
import { findChangedLine } from './find-changed-line.ts';
import { maskRandomIDs } from './mask-random-ids.ts';
import { parseRecordingArgs } from './parse-recording-args.ts';
import { parseV1Frames } from './parse-v1-frames.ts';
import { renderTranscript } from './render-transcript.ts';

const RECORDING_PATH = fileURLToPath(new URL('v1-transcript.txt', import.meta.url));
const RECORDER_PATH = fileURLToPath(new URL('../recorder/v1-recorder.ts', import.meta.url));

// where the recorder lands in the v1 checkout, beside the test helpers it imports
const RECORDER_IN_V1 = 'apps/server/src/record-comparison-requests.test.ts';

interface RecordingIO {
  readonly print: (line: string) => void;
}

// Runs the comparison conversation through a v1 checkout, and writes what v1 sent the model as the
// recording. With --check, it compares the text with the recording and writes nothing.
export async function runV1Recording(args: readonly string[], io: RecordingIO): Promise<number> {
  const parsed = parseRecordingArgs(args);

  if (parsed.kind === 'invalid') {
    io.print(parsed.message);

    return 2;
  }

  const checkout = resolve(parsed.checkout);

  const changes = await $`git -C ${checkout} status --porcelain`.quiet().nothrow();

  if (changes.exitCode !== 0 || changes.text() !== '') {
    io.print(`Record from a clean v1 checkout: ${checkout} has changes, or is no git checkout.`);

    return 1;
  }

  const head = await $`git -C ${checkout} rev-parse HEAD`.text();

  const commit = head.trim();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-comparison-'));

  const framesPath = join(folder, 'frames.json');
  const recorderPath = join(checkout, RECORDER_IN_V1);

  try {
    await copyFile(RECORDER_PATH, recorderPath);

    const run = await $`bun test ${RECORDER_IN_V1} --timeout 120000`
      .cwd(checkout)
      .env({ ...process.env, NIXIE_COMPARISON_OUT: framesPath })
      .nothrow();

    if (run.exitCode !== 0) {
      io.print(`The recorder failed in ${checkout}, with exit code ${run.exitCode}.`);

      return 1;
    }

    const framesText = await readFile(framesPath, 'utf8');

    const frames: unknown = JSON.parse(framesText);

    const rendered = renderTranscript(
      'What nixie v1 sends the model in the comparison conversation',
      parseV1Frames(frames),
    );

    // The commit goes last, so a check against another commit names the first line that changed.
    const text = `${maskRandomIDs(rendered)}\nRecorded from v1 at ${commit}.\n`;

    return parsed.isCheck ? await runCheck(text, io) : await runWrite(text, io);
  } finally {
    await rm(recorderPath, { force: true });
    await rm(folder, { recursive: true, force: true });
  }
}

async function runCheck(text: string, io: RecordingIO): Promise<number> {
  const recorded = await readFile(RECORDING_PATH, 'utf8');

  const line = findChangedLine(recorded, text);

  if (line === null) {
    io.print('v1 gives the recorded text.');

    return 0;
  }

  io.print(`v1 differs from the recording, first at line ${line}.`);

  return 1;
}

async function runWrite(text: string, io: RecordingIO): Promise<number> {
  await writeFile(RECORDING_PATH, text);

  io.print(`Wrote ${RECORDING_PATH}.`);

  return 0;
}

if (import.meta.main) {
  process.exitCode = await runV1Recording(process.argv.slice(2), {
    print: (line) => {
      console.log(line);
    },
  });
}
