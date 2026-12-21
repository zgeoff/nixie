import type { Files } from '@heynixie/files';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_KINDS, KEEPS_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { codeRunInput } from '../inputs/code-run-input.ts';
import type { CodeRunPlan } from '../run/prepare-code-run.ts';
import { prepareCodeRun } from '../run/prepare-code-run.ts';
import type { CodeScope, PreparedRun } from '../types.ts';
import { codeRefused, runID } from './code-refused.ts';

const codeRunOutput = z.object({
  kind: z.literal('ran'),
  run: runID,
  exitCode: z.int().nullable(),
  signal: z.string().nullable(),
  stdout: field.outsideText(),
  stderr: field.outsideText(),

  // the first limit the program reached, as a sentence, or null
  limit: z.string().nullable(),

  // each file the program wrote, named by its path under out/
  files: z.array(field.file()),
});

// The run keeps the program's output in a sealed event and each file it wrote in the files service,
// but only when every input it read is still there, so a forget during the run leaves no copy of a
// forgotten file.
export function buildRunCode(
  plan: CodeRunPlan & { readonly files: Pick<Files, 'save'> },
): Operation<
  CodeScope,
  z.infer<typeof codeRunInput>,
  z.infer<typeof codeRunOutput>,
  z.infer<typeof codeRefused>,
  PreparedRun
> {
  return {
    description:
      'Runs a short program, such as a calculation, a file conversion or a chart, and returns its ' +
      'exit code, its output and the files it wrote, each with a file ID. Use it when an answer ' +
      'needs exact numbers or a made file, and give the file to {{ owner.name }} with file_send. ' +
      'Each call runs in a new code sandbox from the code image that nixie destroys when the call ' +
      'returns, so only files carry over, by file ID. The program has network none, credentials ' +
      "none and no route to nixie's tools, so it gets outside data only through files. The " +
      'sandbox holds Python 3.13 with numpy, pandas, scipy, duckdb, matplotlib with Pillow, ' +
      'openpyxl, pdfplumber and python-docx, Bun, and bash, sqlite, jq, ripgrep, git and the ' +
      'common file and text tools. Nothing can be installed, and it has no ffmpeg, polars or ' +
      'ImageMagick. pandas reads a CSV of up to about 90 MB in the 512 MiB of memory, so read a ' +
      'larger one with duckdb. The program runs 60 s at most. The inputs total 64 MiB at most, and ' +
      'out/ holds 50 files and 20 MiB at most, or the call returns no files. The result shows the ' +
      'first 32 KiB of each stream, with the rest as a file. A limit the program reaches comes ' +
      'back in limit, with the output so far.',
    toolName: 'code_run',
    input: codeRunInput,
    output: codeRunOutput,
    refusal: codeRefused,
    impact: () => KEEPS_RUN,
    describe: (input) => {
      const files = input.files ?? [];

      return {
        sentence: `Run a ${input.language} program in a sandbox with no network`,
        fields: [
          { label: 'Program', value: input.program },
          ...files.map((entry) => ({
            label: `Input file ${entry.path}`,
            file: { type: FILE_SUBJECT_TYPE, id: entry.file },
          })),
        ],
        approveLabel: 'Run program',
      };
    },
    prepare: (input, context) => prepareCodeRun(plan, input, context),
    apply: async (tx, _input, prepared) => {
      if (prepared.kind === 'refused') {
        return refuse(prepared);
      }

      const lost = await readLostInput(tx, prepared.inputs);

      if (lost !== null) {
        return refuse({ kind: 'refused', message: lost } as const);
      }

      const run = tx.newSubject(RUN_SUBJECT_TYPE);

      await tx.append({
        kind: CODE_KINDS.ran,
        subject: run,
        clear: { files: prepared.staged.map((staged) => staged.staged) },
        payload: { stdout: prepared.stdout, stderr: prepared.stderr },
      });

      const files = [];

      for (const staged of prepared.staged) {
        const saved = await plan.files.save(tx.wired, staged, { copies: [run] });

        files.push(saved.id);
      }

      return done({
        kind: 'ran',
        run: run.id,
        exitCode: prepared.exitCode,
        signal: prepared.signal,
        stdout: prepared.stdout,
        stderr: prepared.stderr,
        limit: prepared.limit,
        files,
      } as const);
    },
  };
}

// Says why an input the program read is gone, or null when none is.
async function readLostInput(
  tx: ReadTx<CodeScope>,
  inputs: readonly string[],
): Promise<string | null> {
  for (const fileID of inputs) {
    const isErased = await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id: fileID });

    if (isErased) {
      return `The file ${fileID} was forgotten during the run, so nixie kept nothing from it.`;
    }
  }

  return null;
}
