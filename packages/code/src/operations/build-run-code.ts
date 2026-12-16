import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { CODE_KINDS, RUN_SUBJECT_TYPE } from '../constants.ts';
import { parseCodeRunInput } from '../inputs/parse-code-run-input.ts';
import type { CodeRunPlan } from '../run/prepare-code-run.ts';
import { prepareCodeRun } from '../run/prepare-code-run.ts';
import type { CodeRunInput, CodeRunOutput, PreparedRun, UsedInput } from '../types.ts';

// The run stores the program's output and files in one sealed event, but only when every input it
// read is still stored, so a forget during the run leaves no copy of a forgotten file.
export function buildRunCode(
  plan: CodeRunPlan,
): Operation<CodeRunInput, CodeRunOutput, PreparedRun> {
  return operation<CodeRunInput, CodeRunOutput, PreparedRun>({
    parse: parseCodeRunInput,
    prepare: (input, signal, scope) => prepareCodeRun(plan, input, signal, scope),
    run(tx, _input, prepared) {
      if (prepared.kind === 'refused') {
        return prepared;
      }

      const lost = readLostInput(tx, prepared.inputs);

      if (lost !== null) {
        return { kind: 'refused', message: lost };
      }

      const runID = tx.newID();
      const stored = prepared.written.map((written) => ({ file: tx.newID(), written }));

      const files = stored.map((entry) => ({
        file: entry.file,
        path: entry.written.path,
        bytes: entry.written.content.byteLength,
        mediaType: entry.written.mediaType,
      }));

      tx.append({
        kind: CODE_KINDS.ran,
        subject: { type: RUN_SUBJECT_TYPE, id: runID },
        payload: {
          stdout: prepared.stdout,
          stderr: prepared.stderr,
          paths: files.map((written) => ({ file: written.file, path: written.path })),
        },
        open: {
          scope: prepared.scope,
          files: files.map((written) => ({
            file: written.file,
            bytes: written.bytes,
            mediaType: written.mediaType,
          })),
        },
        attachments: stored.map((entry) => ({
          attachmentID: entry.file,
          bytes: entry.written.content,
        })),
      });

      return {
        kind: 'ran',
        run: runID,
        exitCode: prepared.exitCode,
        signal: prepared.signal,
        stdout: prepared.stdout,
        stderr: prepared.stderr,
        limit: prepared.limit,
        files,
      };
    },
  });
}

// Says why an input the program read can no longer be read, or null when every one can.
function readLostInput(tx: WriteTx, inputs: readonly UsedInput[]): string | null {
  for (const used of inputs) {
    const opened = tx.readAttachment(used.eventID, used.file);

    if (opened.kind === 'erased') {
      return `The file ${used.file} was forgotten during the run, so nixie kept nothing from it.`;
    }

    if (opened.kind === 'damaged') {
      return `The stored copy of the file ${used.file} is damaged, so nixie kept nothing from the run.`;
    }
  }

  return null;
}
