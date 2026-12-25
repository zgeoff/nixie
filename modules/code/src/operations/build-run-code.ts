import type { Files, SaveOptions } from '@heynixie/files';
import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, field, refuse } from '@heynixie/kernel';
import type { DescriptionField, Operation, ReadDb, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_KINDS, CODE_RUN_LIMITS, KEEPS_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { buildCodeRunInput } from '../inputs/code-run-input.ts';
import type { CodeRunFileInput, CodeRunInput } from '../inputs/code-run-input.ts';
import { checkCodeRun } from '../run/check-code-run.ts';
import type { CodeRunPlan } from '../run/prepare-code-run.ts';
import { prepareCodeRun } from '../run/prepare-code-run.ts';
import type { CodeInputPorts, CodeScope, CodeTables, PreparedRun, StagedOutput } from '../types.ts';
import { codeRefused, runID } from './code-refused.ts';

const stream = z.object({
  // the first 32 KiB
  text: field.outsideText(),

  // all that the program wrote to it
  bytes: z.int(),

  // true past 1 MiB, where the kept file ends too
  isCut: z.boolean(),

  // the kept stream, once it passes 32 KiB
  fileID: field.file().nullable(),
});

const writtenFile = z.object({ fileID: field.file(), path: field.outsideText() });

const codeRunOutput = z.object({
  kind: z.literal('ran'),
  run: runID,
  exitCode: z.int().nullable(),
  signal: z.string().nullable(),
  stdout: stream,
  stderr: stream,

  // the first limit the program reached, or null
  limit: z
    .object({
      kind: z.enum(['wall_time', 'memory', 'killed', 'output', 'files']),
      sentence: z.string(),
    })
    .nullable(),

  // files under out/ whose names are in a broken encoding
  filesLeftOut: z.int(),

  // from the program's start to its end
  seconds: z.number(),

  // each file the program wrote, by its path from the work folder
  files: z.array(writtenFile),

  // the first pictures among them, which the model sees at once
  pictures: z.array(field.file({ isShown: true })).max(CODE_RUN_LIMITS.shownPictures),
  isPrivate: z.boolean(),
});

// The types that a file gets from its bytes alone, so a table named like a picture is none.
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

// The kernel closes each refusal and failure of an operation that has this, because no output says
// whether one was private. So a nixie with no notes to read leaves it out.
const READS_PRIVATE_NOTES = {
  isPrivate: (_input: CodeRunInput, output: z.infer<typeof codeRunOutput>) => output.isPrivate,
};

// The run keeps the program's output in a sealed event and each file it wrote in the files service.
export function buildRunCode(
  plan: CodeRunPlan & { readonly files: Pick<Files, 'save'> },
): Operation<
  CodeScope,
  CodeRunInput,
  z.infer<typeof codeRunOutput>,
  z.infer<typeof codeRefused>,
  PreparedRun
> {
  const ports = plan.ports;

  return {
    description: buildDescription(ports),
    ...(ports.notes === undefined ? {} : READS_PRIVATE_NOTES),
    toolName: 'code_run',
    input: buildCodeRunInput(ports),
    output: codeRunOutput,
    refusal: codeRefused,
    check: async (input, tx) => {
      const message = await checkCodeRun(plan, input, tx);

      return message === null
        ? undefined
        : { kind: 'refused', refusal: { kind: 'refused', message } };
    },
    impact: () => KEEPS_RUN,
    describe: (input) => {
      const files = input.files ?? [];
      const skills = input.skills ?? [];

      return {
        sentence: `Run a ${input.language} program in a sandbox with no network`,
        fields: [
          {
            label: 'Runs in',
            value:
              'a new code sandbox from the code image that nixie destroys when the call returns',
          },
          { label: 'Network', value: 'none' },
          { label: 'Credentials', value: 'none' },
          ...(files.length === 0 ? [{ label: 'Input files', value: 'none' }] : []),
          ...files.map((entry) => describeFile(entry)),
          ...(ports.readSkill === undefined
            ? []
            : [
                {
                  label: 'Skills',
                  value: skills.length === 0 ? 'none' : `${skills.join(', ')}, read-only`,
                },
              ]),
        ],
        approveLabel: 'Run program',
      };
    },
    prepare: (input, context) => prepareCodeRun(plan, input, context),
    apply: async (tx, input, prepared) => {
      if (prepared.kind === 'refused') {
        return refuse(prepared);
      }

      const run = tx.newSubject(RUN_SUBJECT_TYPE);

      await tx.append({
        kind: CODE_KINDS.ran,
        subject: run,

        // The output can repeat an input. The files it wrote copy the run alone, so they stay.
        references: prepared.inputs.map((target) => ({ role: 'quotes', target })),
        clear: {
          files: prepared.staged.map((file) => file.staged),
          streams: prepared.staged
            .filter((file) => file.stream !== null)
            .map((file) => file.staged),
          hadFiles: (input.files ?? []).length > 0,
        },

        // The action's result holds what the program printed. A forget of the action would leave a
        // copy here, which no page shows.
        payload: {},
      });

      // A kept stream repeats the inputs as the output does, and a forget never goes on from the run
      // to it, so it copies them itself, with the code run that wrote each one.
      const sources = [run, ...prepared.inputs, ...(await readWriters(tx.db, prepared.inputs))];

      // The Files page puts the last file saved first, so the last path is saved first.
      for (const file of prepared.staged.toReversed()) {
        const kept: SaveOptions =
          file.stream === null ? { copies: [run] } : { copies: sources, isListed: false };

        await plan.files.save(tx.wired, file, kept);
      }

      const files = prepared.staged.filter((file) => file.stream === null);

      const findStream = (name: StagedOutput['stream']) =>
        prepared.staged.find((file) => file.stream === name)?.staged ?? null;

      return done({
        kind: 'ran',
        run: run.id,
        exitCode: prepared.exitCode,
        signal: prepared.signal,
        stdout: { ...prepared.stdout, fileID: findStream('stdout') },
        stderr: { ...prepared.stderr, fileID: findStream('stderr') },
        limit: prepared.limit,
        filesLeftOut: prepared.filesLeftOut,
        seconds: prepared.seconds,
        files: files.map((file) => ({ fileID: file.staged, path: file.path })),
        pictures: files
          .filter((file) => PICTURE_TYPES.has(file.mediaType))
          .slice(0, CODE_RUN_LIMITS.shownPictures)
          .map((file) => file.staged),
        isPrivate: prepared.isPrivate,
      } as const);
    },
  };
}

function buildDescription(ports: CodeInputPorts): string {
  const skills =
    ports.readSkill === undefined ? '' : 'It reads each skill you name in skills, under /skills/. ';

  return `Runs a short program, such as a calculation, a file conversion or a chart, and returns its exit code, its output and the files it wrote, each with a file ID. Use it when an answer needs exact numbers or a made file, and give the file to {{ owner.name }} with files_send. Each call starts in an empty sandbox with no network, no credentials and no way to call your other tools, so pass what it needs in files. ${skills}It holds Python 3.13 with numpy, pandas, scipy, duckdb, matplotlib with Pillow, openpyxl, pdfplumber and python-docx, Bun, and bash, sqlite, jq, ripgrep, git and the common file and text tools. Nothing can be installed, and it has no ffmpeg, polars or ImageMagick. The program has 512 MiB of memory, so read a CSV over about 90 MB with duckdb and not pandas. It runs 60 s at most, and limit names a limit it reached, with the output so far. The result shows the first 32 KiB of each stream, with the rest as a file.`;
}

function describeFile(entry: CodeRunFileInput): DescriptionField {
  const label = `Input file ${entry.path}`;

  if (entry.fileID !== undefined) {
    return { label, file: { type: FILE_SUBJECT_TYPE, id: entry.fileID } };
  }

  return { label, value: entry.noteID === undefined ? 'a page it fetched' : 'a note' };
}

// The code runs that wrote the input files, each once.
async function readWriters(
  db: ReadDb<CodeTables>,
  inputs: readonly SubjectRef[],
): Promise<readonly SubjectRef[]> {
  const fileIDs = inputs.filter((ref) => ref.type === FILE_SUBJECT_TYPE).map((ref) => ref.id);

  const rows = await db
    .selectFrom('code_outputs')
    .select('run_id')
    .distinct()
    .where('file_id', 'in', fileIDs)
    .execute();

  return rows.map((row) => ({ type: RUN_SUBJECT_TYPE, id: row.run_id }));
}
