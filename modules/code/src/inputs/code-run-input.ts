import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_RUN_LIMITS } from '../constants.ts';

const PATH_PATTERN = /^[A-Za-z0-9._/-]+$/u;
const BAD_PATH = 'must be at most 200 letters, digits, dots, underscores, hyphens and slashes';

const codeRunFileInput = z.strictObject(
  {
    path: z
      .string()
      .regex(PATH_PATTERN, { error: BAD_PATH })
      .max(CODE_RUN_LIMITS.pathCharacters, { error: BAD_PATH })
      .describe(
        'Where the file lands, relative to the work folder and outside out/, such as data/orders.csv.',
      ),
    fileID: field
      .file()
      .describe('A file in this conversation, such as one an earlier program wrote.'),
  },
  { error: 'give each file a path and the ID of a file, and nothing else' },
);

// The input of code.run, with its rules across files: no part that is empty or only dots, nothing under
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
  },
  { error: (issue) => pickUnknownKeyIssue(issue) },
);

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

function pickUnknownKeyIssue(issue: z.core.$ZodRawIssue): string | undefined {
  return issue.code === 'unrecognized_keys'
    ? `leave out ${issue.keys.join(', ')}: send only language, program and files`
    : undefined;
}
