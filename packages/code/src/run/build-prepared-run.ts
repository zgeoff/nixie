import { CODE_RUN_LIMITS } from '../constants.ts';
import type { PreparedRun, UsedInput } from '../types.ts';
import { isFilesLimitPassed, sumBytes } from './collect-out-listing.ts';
import { pickCodeRunLimit } from './pick-code-run-limit.ts';
import { pickMediaType } from './pick-media-type.ts';
import type { ProgramRun } from './run-code-program.ts';

// What the run step stores of a finished program: its streams cut to what the result shows, the
// first limit it reached, and each file it wrote, unless out/ passed a files limit.
export function buildPreparedRun(
  scope: string,
  inputs: readonly UsedInput[],
  program: ProgramRun,
): PreparedRun {
  const isOverFiles = isFilesLimitPassed(program.listed, program.isListingCut);

  const limit = pickCodeRunLimit({
    didStop: program.didStop,
    signal: program.exit.signal,
    before: program.before,
    after: program.after,
    cutStreams: [
      ...(program.exit.stdout.isCut ? ['stdout' as const] : []),
      ...(program.exit.stderr.isCut ? ['stderr' as const] : []),
    ],
    filesPassed: isOverFiles
      ? { count: program.listed.length, bytes: sumBytes(program.listed) }
      : null,
  });

  return {
    kind: 'ran',
    scope,
    inputs,
    exitCode: program.exit.code,
    signal: program.exit.signal,
    stdout: buildShownText(program.exit.stdout.bytes),
    stderr: buildShownText(program.exit.stderr.bytes),
    limit: limit?.sentence ?? null,
    written: program.copied.map((content, index) => {
      const path = program.listed[index]?.path ?? `out/file-${String(index + 1)}`;

      return { path, mediaType: pickMediaType(path, content), content };
    }),
  };
}

function buildShownText(bytes: Uint8Array): string {
  const shown = bytes.subarray(0, CODE_RUN_LIMITS.shownStreamBytes);

  const text = new TextDecoder().decode(shown);

  return bytes.byteLength > shown.byteLength ? `${text}\n[cut at 32 KiB]` : text;
}
