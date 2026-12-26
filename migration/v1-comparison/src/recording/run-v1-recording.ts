import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { $ } from 'bun';
import { buildMaskedTranscript } from '../transcript/build-masked-transcript.ts';
import { maskRandomIDs } from '../transcript/mask-random-ids.ts';
import { renderTranscript } from '../transcript/render-transcript.ts';
import { findChangedLine } from './find-changed-line.ts';
import { formatRecordedRequests } from './format-recorded-requests.ts';
import { parseRecordedRequests } from './parse-recorded-requests.ts';
import { parseRecordingArgs } from './parse-recording-args.ts';
import { parseV1Recording } from './parse-v1-recording.ts';

const RECORDING_PATH = fileURLToPath(new URL('v1-transcript.txt', import.meta.url));
const REQUESTS_PATH = fileURLToPath(new URL('v1-requests.json', import.meta.url));
const RECORDER_PATH = fileURLToPath(new URL('../../recorder/v1-recorder.ts', import.meta.url));

// where the recorder lands in the v1 checkout, beside the test helpers it imports
const RECORDER_IN_V1 = 'apps/server/src/record-comparison-requests.test.ts';

interface RecordingIO {
  readonly print: (line: string) => void;
}

// Runs the comparison conversation through a v1 checkout, and writes what v1 sent the model as the
// recording. With --check, it compares the text with the recording and leaves the recording as it
// is. Both copy the recorder into the checkout, because it imports v1's own test helpers.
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
    const transcript = buildMaskedTranscript(parseV1Recording(frames), maskRandomIDs);

    const recording = {
      // The commit goes last, so a check against another commit names the first line that changed.
      text: `${renderTranscript(TITLE, transcript)}\nRecorded from v1 at ${commit}.\n`,

      // The comparison reads the requests from here.
      requests: formatRecordedRequests(transcript),
    };

    return parsed.isCheck ? await runCheck(recording, io) : await runWrite(recording, io);
  } finally {
    await rm(recorderPath, { force: true });
    await rm(folder, { recursive: true, force: true });
  }
}

const TITLE = 'What nixie v1 sends the model in the comparison conversation';

interface Recording {
  readonly text: string;
  readonly requests: string;
}

async function runCheck(recording: Recording, io: RecordingIO): Promise<number> {
  const recordedText = await readFile(RECORDING_PATH, 'utf8');
  const recordedRequests = await readFile(REQUESTS_PATH, 'utf8');

  const line = findChangedLine(recordedText, recording.text);

  // The repo's formatter lays the JSON out again, so the check compares what it holds.
  const isSameRequests = isDeepStrictEqual(
    parseRecordedRequests(recordedRequests),
    parseRecordedRequests(recording.requests),
  );

  if (line === null && isSameRequests) {
    io.print('v1 gives the recorded text.');

    return 0;
  }

  const message =
    line === null
      ? `v1 gives the recorded text, and differs from the recorded requests in ${REQUESTS_PATH}.`
      : `v1 differs from the recording, first at line ${line}.`;

  io.print(message);

  return 1;
}

async function runWrite(recording: Recording, io: RecordingIO): Promise<number> {
  await writeFile(RECORDING_PATH, recording.text);
  await writeFile(REQUESTS_PATH, recording.requests);

  io.print(`Wrote ${RECORDING_PATH} and ${REQUESTS_PATH}.`);

  return 0;
}

if (import.meta.main) {
  process.exitCode = await runV1Recording(process.argv.slice(2), {
    print: (line) => {
      console.log(line);
    },
  });
}
