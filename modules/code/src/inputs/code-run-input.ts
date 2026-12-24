import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_RUN_LIMITS } from '../constants.ts';

const PATH_PATTERN = /^[A-Za-z0-9._/-]+$/u;

const codeRunFileInput = z.strictObject(
  {
    path: z
      .string()
      .regex(PATH_PATTERN, { error: (issue) => describeBadPath(issue.input) })
      .max(CODE_RUN_LIMITS.pathCharacters, { error: (issue) => describeBadPath(issue.input) })
      .describe(
        'Where the file lands, relative to the work folder and outside out/, such as data/orders.csv.',
      ),
    fileID: field
      .file()
      .describe('A file in this conversation, such as one an earlier program wrote.'),
  },
  { error: 'give each file a path and the ID of a file, and nothing else' },
);

// The input of code.run, with its rules across files: no empty, "." or ".." segment, nothing under
// out/, no path twice, and no path that is also a folder of another.
export const codeRunInput = z.strictObject(
  {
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
      .array(codeRunFileInput, {
        error: 'set files to a list of up to 50 { path, fileID } entries',
      })
      .max(CODE_RUN_LIMITS.inputFiles, {
        error: 'set files to a list of up to 50 { path, fileID } entries',
      })
      .superRefine((files, ctx) => {
        const problem = findPathProblem(files.map((entry) => entry.path));

        if (problem !== null) {
          ctx.addIssue({ code: 'custom', message: problem });
        }
      })
      .optional()
      .describe(
        'Up to 50 input files, 64 MiB in all, each at its path in the work folder, such as [{"path": "orders.csv", "fileID": "fle_3k9a"}]. Leave it out for none.',
      ),
  },
  { error: (issue) => pickUnknownKeyIssue(issue) },
);

function describeBadPath(path: unknown): string {
  return `write the path ${String(path).slice(0, 40)} in at most 200 letters, digits, ".", "_", "-" and "/"`;
}

function findPathProblem(paths: readonly string[]): string | null {
  for (const path of paths) {
    const segments = path.split('/');

    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      return `the path ${path} has an empty, "." or ".." segment`;
    }

    if (segments[0] === 'out') {
      return `the path ${path} is under out/, which holds the files the program writes`;
    }
  }

  if (new Set(paths).size !== paths.length) {
    return 'a path is listed twice';
  }

  const folder = paths.find((path) => paths.some((other) => other.startsWith(`${path}/`)));

  return folder === undefined ? null : `the path ${folder} is both a file and a folder`;
}

function pickUnknownKeyIssue(issue: z.core.$ZodRawIssue): string | undefined {
  return issue.code === 'unrecognized_keys'
    ? `leave out ${issue.keys.join(', ')}: send only language, program and files`
    : undefined;
}
