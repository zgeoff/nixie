import { boundedText, uniqueItems } from '@heynixie/tools/definition';
import { z } from 'zod';

export const codeRunLanguages = ['python', 'javascript', 'typescript', 'bash'] as const;

type CodeRunFileInput =
  | { readonly path: string; readonly file: string }
  | { readonly path: string; readonly note: string }
  | { readonly path: string; readonly image: string }
  | { readonly path: string; readonly page: string };

export interface CodeRunInput {
  readonly language: (typeof codeRunLanguages)[number];
  readonly program: string;
  readonly files: readonly CodeRunFileInput[];
  readonly skills: readonly string[];
}

const pathSchema = boundedText({ minLength: 1, maxLength: 200 })
  .regex(/^[A-Za-z0-9._/-]+$/u)
  .describe(
    'Where the file lands, relative to the work folder and outside out/, such as ' +
      'data/orders.csv.',
  );

const fileInputs = {
  file: 'A file an earlier code run in this conversation wrote, by its file ID, such as f7k2m9p4qa.',
  note:
    'A note, by its ID, such as n3k8p2m6qa, as a markdown file of its current body. Only a ' +
    'caller that holds notebook.read can pass one.',
  image:
    'A stored image, by its image ID, such as k3v9q2m7xa, as the bytes it is stored with, ' +
    'which are PNG unless the image says otherwise.',
  page: "A page this session fetched, by its page ID, as a file of the page's stored text.",
} as const;

const fileInputSchema = z.xor([
  z.strictObject({ path: pathSchema, file: buildIDInput('file') }).describe(fileInputs.file),
  z.strictObject({ path: pathSchema, note: buildIDInput('note') }).describe(fileInputs.note),
  z.strictObject({ path: pathSchema, image: buildIDInput('image') }).describe(fileInputs.image),
  z.strictObject({ path: pathSchema, page: buildIDInput('page') }).describe(fileInputs.page),
]);

const skillsSchema = uniqueItems(z.array(z.string().min(1)).max(10))
  .exactOptional()
  .describe(
    'Up to 10 skills from your skill list, each copied read-only to /skills/<name>/, ' +
      'such as ["invoice-format"]. Leave it out for none.',
  );

// The input of code.run: the tool states it, and the call checks it again against the rules that a
// schema cannot state.
export const codeRunInput = z.strictObject({
  language: z
    .enum(codeRunLanguages)
    .describe(
      'The language of the program: python, javascript or typescript, which Bun runs, or bash.',
    ),
  program: boundedText({ minLength: 1, maxLength: 100_000 }).describe(
    'The program, up to 100,000 characters, which runs as one file in the work folder ' +
      'and writes the files it returns under out/.',
  ),
  files: z
    .array(fileInputSchema)
    .max(50)
    .exactOptional()
    .describe(
      'Up to 50 input files, each at its path in the work folder, such as [{"path": ' +
        '"orders.csv", "file": "f7k2m9p4qa"}]. Leave it out for none.',
    ),
  skills: skillsSchema,
});

function buildIDInput(kind: keyof typeof fileInputs) {
  return z.string().min(1).describe(fileInputs[kind]);
}

// The input's shape, which the tool's schema also states: the fields, the path pattern and the
// limits, with none of the rules across files. Null when the shape is wrong.
export function parseCodeRunShape(raw: unknown): z.infer<typeof codeRunInput> | null {
  const parsed = codeRunInput.safeParse(raw);

  return parsed.success ? parsed.data : null;
}

export type CodeRunInputParse =
  | { readonly kind: 'ok'; readonly input: CodeRunInput }
  | { readonly kind: 'refused'; readonly message: string };

// The input after the tool schema has passed it, checked against the path rules and the
// distinctness rules that the schema cannot state.
export function parseCodeRunInput(raw: unknown): CodeRunInputParse {
  const parsed = codeRunInput.safeParse(raw);

  if (!parsed.success) {
    return { kind: 'refused', message: 'The code.run input is not valid.' };
  }

  const files = parsed.data.files ?? [];
  const skills = parsed.data.skills ?? [];
  const pathProblem = findPathProblem(files.map((file) => file.path));

  if (pathProblem !== null) {
    return { kind: 'refused', message: pathProblem };
  }

  if (new Set(skills).size !== skills.length) {
    return { kind: 'refused', message: 'A skill is listed twice.' };
  }

  return {
    kind: 'ok',
    input: { language: parsed.data.language, program: parsed.data.program, files, skills },
  };
}

function findPathProblem(paths: readonly string[]): string | null {
  for (const path of paths) {
    const segments = path.split('/');

    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      return `The path ${path} has an empty, "." or ".." segment.`;
    }

    if (segments[0] === 'out') {
      return `The path ${path} is under out/, which holds the files the program writes.`;
    }
  }

  if (new Set(paths).size !== paths.length) {
    return 'A path is listed twice.';
  }

  const folder = paths.find((path) => paths.some((other) => other.startsWith(`${path}/`)));

  return folder === undefined ? null : `The path ${folder} is both a file and a folder.`;
}
