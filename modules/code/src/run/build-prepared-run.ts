import { CODE_RUN_LIMITS } from '../constants.ts';
import type {
  CollectedOutput,
  FinishedRun,
  StreamEnding,
  StreamName,
  WrittenFile,
} from '../types.ts';
import { isFilesLimitPassed, sumBytes } from './collect-out-listing.ts';
import { pickCodeRunLimit } from './pick-code-run-limit.ts';
import { pickMediaType } from './pick-media-type.ts';
import type { ProgramRun } from './run-code-program.ts';

const STREAMS = ['stdout', 'stderr'] as const satisfies readonly StreamName[];

// What the run keeps of a finished program: its streams cut to what the result shows, the first
// limit it reached, and each file it wrote, unless out/ passed a files limit.
export function buildPreparedRun(program: ProgramRun): FinishedRun {
  const isOverFiles = isFilesLimitPassed(program.listed, program.isListingCut);

  const limit = pickCodeRunLimit({
    didStop: program.didStop,
    signal: program.exit.signal,
    before: program.before,
    after: program.after,
    cutStreams: STREAMS.filter((stream) => program.exit[stream].isCut),
    filesPassed: isOverFiles
      ? { count: program.listed.length, bytes: sumBytes(program.listed) }
      : null,
  });

  return {
    kind: 'ran',
    exitCode: program.exit.code,
    signal: program.exit.signal,
    stdout: buildStreamEnding(program.exit.stdout),
    stderr: buildStreamEnding(program.exit.stderr),
    limit,
    filesLeftOut: program.filesLeftOut,
    seconds: Math.round(program.durationMs / 100) / 10,
    written: [
      ...program.copied.map((content, index): WrittenFile => {
        const path = program.listed[index]?.path ?? `out/file-${String(index + 1)}`;

        return { path, mediaType: pickMediaType(path, content), content, stream: null };
      }),
      ...buildStreamFiles(program),
    ],
  };
}

function buildStreamEnding(output: CollectedOutput): StreamEnding {
  const shown = output.bytes.subarray(0, CODE_RUN_LIMITS.shownStreamBytes);

  return {
    text: new TextDecoder().decode(shown),
    bytes: output.totalBytes,
    isCut: output.isCut,
  };
}

// A stream past the shown size keeps what the sandbox collected of it, up to its exec cap, as a
// file that counts toward neither files limit.
function buildStreamFiles(program: ProgramRun): WrittenFile[] {
  return STREAMS.filter(
    (stream) => program.exit[stream].totalBytes > CODE_RUN_LIMITS.shownStreamBytes,
  ).map((stream) => ({
    path: `.${stream}`,
    mediaType: 'text/plain',
    content: program.exit[stream].bytes,
    stream,
  }));
}
