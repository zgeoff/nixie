import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_RUN_LIMITS } from '../constants.ts';
import type { CodeInputPorts, CodeLanguage, CodeTextPort } from '../types.ts';

// One input of a program, at its path. It names exactly one thing.
export interface CodeRunFileInput {
  readonly path: string;
  readonly fileID?: string | undefined;
  readonly noteID?: string | undefined;
  readonly pageID?: string | undefined;
}

export interface CodeRunInput {
  readonly language: CodeLanguage;
  readonly program: string;
  readonly files?: readonly CodeRunFileInput[] | undefined;
  readonly skills?: readonly string[] | undefined;
}

// A skill that a feature brings has the feature's name and a colon before its own.
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?::[a-z0-9]+(?:-[a-z0-9]+)*)?$/u;

const skillsInput = z
  .array(
    z
      .string()
      .regex(SKILL_NAME_PATTERN, { error: 'must be the name of a skill on your skill list' }),
    { error: 'set skills to a list of up to 10 skill names' },
  )
  .max(CODE_RUN_LIMITS.inputSkills, { error: 'set skills to a list of up to 10 skill names' })
  .superRefine((names, ctx) => {
    const repeat = names.findIndex((name, index) => names.indexOf(name) !== index);

    if (repeat !== -1) {
      ctx.addIssue({ code: 'custom', path: [repeat], message: 'is the name of an earlier skill' });
    }
  })
  .optional()
  .describe(
    'Up to 10 skills from your skill list, each copied read-only to /skills/<name>/, such as ["invoice-format"]. Leave it out for none.',
  );

// The input of code.run, with its rules across files: no part that is empty or only dots, nothing under
// out/, no path twice, and no path that is also a folder of another. It names a note, a page or a
// skill only when the distribution can read one.
export function buildCodeRunInput(ports: CodeInputPorts): z.ZodType<CodeRunInput> {
  const hasSkills = ports.readSkill !== undefined;
  const entryShape = `{ path, ${collectSourceNames(ports).join(' or ')} }`;
  const filesError = `set files to a list of up to 50 ${entryShape} entries`;

  const shape = {
    language: z
      .enum(['python', 'javascript', 'typescript', 'bash'], {
        error: 'set language to python, javascript, typescript or bash',
      })
      .describe(
        'The language of the program: python, javascript or typescript, which Bun runs, or bash.',
      ),
    program: z
      .string({ error: 'set program to the code, up to 100,000 characters' })
      .min(1, { error: 'set program to the code, up to 100,000 characters' })
      .max(CODE_RUN_LIMITS.programCharacters, {
        error: 'set program to the code, up to 100,000 characters',
      })
      .describe(
        'The program, up to 100,000 characters. It runs as one file in the work folder. It writes the files it returns under out/, at most 50 files and 20 MiB, or the call returns no files.',
      ),
    files: z
      .array(buildFileEntry(ports), { error: filesError })
      .max(CODE_RUN_LIMITS.inputFiles, { error: filesError })
      .superRefine((files, ctx) => {
        const problem = findPathProblem(files.map((entry) => entry.path));

        if (problem !== null) {
          ctx.addIssue({
            code: 'custom',
            path: [problem.index, 'path'],
            message: problem.message,
          });
        }
      })
      .optional()
      .describe(
        'Up to 50 input files, 64 MiB in all, each at its path in the work folder, such as [{"path": "orders.csv", "fileID": "fle_3k9a"}]. Leave it out for none.',
      ),
  };

  return hasSkills
    ? z.strictObject(
        { ...shape, skills: skillsInput },
        { error: (issue) => pickUnknownKeyIssue(issue, 'language, program, files and skills') },
      )
    : z.strictObject(shape, {
        error: (issue) => pickUnknownKeyIssue(issue, 'language, program and files'),
      });
}

type SourceName = 'fileID' | 'noteID' | 'pageID';

function collectSourceNames(ports: CodeInputPorts): readonly SourceName[] {
  return [
    'fileID',
    ...(ports.readNote === undefined ? [] : ['noteID' as const]),
    ...(ports.readPage === undefined ? [] : ['pageID' as const]),
  ];
}

const PATH_PATTERN = /^[A-Za-z0-9._/-]+$/u;
const BAD_PATH = 'must be at most 200 letters, digits, dots, underscores, hyphens and slashes';

const pathInput = z
  .string()
  .regex(PATH_PATTERN, { error: BAD_PATH })
  .max(CODE_RUN_LIMITS.pathCharacters, { error: BAD_PATH })
  .describe(
    'Where the file lands, relative to the work folder and outside out/, such as data/orders.csv.',
  );

const fileInput = field
  .file()
  .describe('A file in this conversation, such as one an earlier program wrote.');

function buildFileEntry(ports: CodeInputPorts): z.ZodType<CodeRunFileInput> {
  const readNote = ports.readNote;
  const readPage = ports.readPage;
  const names = collectSourceNames(ports).join(', ');
  const error = `give each file a path and one of ${names}, and nothing else`;
  const shape = { path: pathInput, fileID: fileInput.optional() };

  if (readNote !== undefined && readPage !== undefined) {
    return z
      .strictObject(
        { ...shape, noteID: buildNoteInput(readNote), pageID: buildPageInput(readPage) },
        { error },
      )
      .refine((entry) => countSources(entry) === 1, { error });
  }

  if (readNote !== undefined) {
    return z
      .strictObject({ ...shape, noteID: buildNoteInput(readNote) }, { error })
      .refine((entry) => countSources(entry) === 1, { error });
  }

  if (readPage !== undefined) {
    return z
      .strictObject({ ...shape, pageID: buildPageInput(readPage) }, { error })
      .refine((entry) => countSources(entry) === 1, { error });
  }

  return z.strictObject(
    { path: pathInput, fileID: fileInput },
    { error: 'give each file a path and the ID of a file, and nothing else' },
  );
}

function buildNoteInput(port: CodeTextPort) {
  return field
    .id(port.subjectType)
    .describe('A note, as a Markdown file of its current text.')
    .optional();
}

function buildPageInput(port: CodeTextPort) {
  return field
    .id(port.subjectType)
    .describe('A web page you fetched, as a file of its text.')
    .optional();
}

function countSources(entry: CodeRunFileInput): number {
  return [entry.fileID, entry.noteID, entry.pageID].filter((id) => id !== undefined).length;
}

interface PathProblem {
  readonly index: number;
  readonly message: string;
}

function findPathProblem(paths: readonly string[]): PathProblem | null {
  for (const [index, path] of paths.entries()) {
    const segments = path.split('/');

    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      return { index, message: 'has a part that is empty or only dots' };
    }

    if (segments[0] === 'out') {
      return { index, message: 'is under out/, which holds the files the program writes' };
    }
  }

  const repeat = paths.findIndex((path, index) => paths.indexOf(path) !== index);

  if (repeat !== -1) {
    return { index: repeat, message: 'is the path of an earlier file' };
  }

  const folder = paths.findIndex((path) => paths.some((other) => other.startsWith(`${path}/`)));

  return folder === -1 ? null : { index: folder, message: 'is a folder of another file' };
}

function pickUnknownKeyIssue(issue: z.core.$ZodRawIssue, known: string): string | undefined {
  return issue.code === 'unrecognized_keys'
    ? `leave out ${issue.keys.join(', ')}: send only ${known}`
    : undefined;
}
