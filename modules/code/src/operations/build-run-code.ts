import { done, meaning, refuse } from '@heynixie/kernel';
import type { Operation, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_KINDS, FILE_SUBJECT_TYPE, KEEPS_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { codeRunInput } from '../inputs/code-run-input.ts';
import type { CodeRunPlan } from '../run/prepare-code-run.ts';
import { prepareCodeRun } from '../run/prepare-code-run.ts';
import type { CodeScope, PreparedRun, UsedInput } from '../types.ts';
import { codeRefused, fileID, runID } from './code-refused.ts';

const codeFileView = z.object({
  file: fileID,
  path: meaning.outsideText(),
  bytes: z.int(),
  mediaType: z.string(),
});

const codeRunOutput = z.object({
  kind: z.literal('ran'),
  run: runID,
  exitCode: z.int().nullable(),
  signal: z.string().nullable(),
  stdout: meaning.outsideText(),
  stderr: meaning.outsideText(),

  // the first limit the program reached, as a sentence, or null
  limit: z.string().nullable(),
  files: z.array(codeFileView),
});

// The run stores the program's output and files in sealed events, but only when every input it
// read is still stored, so a forget during the run leaves no copy of a forgotten file.
export function buildRunCode(
  plan: CodeRunPlan,
): Operation<
  CodeScope,
  z.infer<typeof codeRunInput>,
  z.infer<typeof codeRunOutput>,
  z.infer<typeof codeRefused>,
  PreparedRun
> {
  return {
    description:
      'Runs a short program in a sandbox of its own, with no network, and returns what it printed ' +
      'and each file it wrote under out/. Use it to compute, convert or chart data. The program ' +
      'runs for at most 60 s with 512 MiB of memory, and up to 50 files of 20 MiB in total come ' +
      'back, each with an ID that a later code_run or code_send_file can use.',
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
          ...(files.length === 0
            ? []
            : [{ label: 'Input files', value: files.map((entry) => entry.path).join(', ') }]),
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
        clear: { scope: prepared.scope },
        payload: { stdout: prepared.stdout, stderr: prepared.stderr },
      });

      const files = [];

      for (const written of prepared.written) {
        const file = tx.newSubject(FILE_SUBJECT_TYPE);
        const bytes = written.content.byteLength;

        await tx.append({
          kind: CODE_KINDS.fileWritten,
          subject: file,
          references: [{ role: 'copies', target: run }],
          clear: { scope: prepared.scope, runID: run.id, bytes, mediaType: written.mediaType },
          payload: { path: written.path },
          attachments: [{ attachmentID: file.id, bytes: written.content }],
        });

        files.push({ file: file.id, path: written.path, bytes, mediaType: written.mediaType });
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

// Says why an input the program read can no longer be read, or null when every one can.
async function readLostInput(
  tx: WriteTx<CodeScope>,
  inputs: readonly UsedInput[],
): Promise<string | null> {
  for (const used of inputs) {
    const opened = await tx.readAttachment(used.eventID, used.file);

    if (opened.kind === 'erased') {
      return `The file ${used.file} was forgotten during the run, so nixie kept nothing from it.`;
    }

    if (opened.kind === 'damaged') {
      return `The stored copy of the file ${used.file} is damaged, so nixie kept nothing from the run.`;
    }
  }

  return null;
}
