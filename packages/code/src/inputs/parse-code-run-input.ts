import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { CODE_RUN_LIMITS } from '../constants.ts';
import type { CodeLanguage, CodeRunFileInput, CodeRunInput } from '../types.ts';

const LANGUAGES: readonly CodeLanguage[] = ['python', 'javascript', 'typescript', 'bash'];

// The input of code.run, with v1's rules across files: no empty, "." or ".." segment, nothing
// under out/, no path twice, and no path that is also a folder of another.
export function parseCodeRunInput(input: unknown): Parsed<CodeRunInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send { language, program, files? }' };
  }

  const extra = Object.keys(input).find((key) => !['language', 'program', 'files'].includes(key));

  if (extra !== undefined) {
    return { kind: 'invalid', issue: `leave out ${extra}: send only language, program and files` };
  }

  const language = LANGUAGES.find((known) => known === input['language']);

  if (language === undefined) {
    return { kind: 'invalid', issue: 'set language to python, javascript, typescript or bash' };
  }

  const program = input['program'];

  if (
    typeof program !== 'string' ||
    program === '' ||
    program.length > CODE_RUN_LIMITS.programCharacters
  ) {
    return { kind: 'invalid', issue: 'set program to the code, up to 100,000 characters' };
  }

  const files = parseFiles(input['files'] ?? []);

  return files.kind === 'invalid'
    ? files
    : { kind: 'valid', input: { language, program, files: files.input } };
}

function parseFiles(value: unknown): Parsed<readonly CodeRunFileInput[]> {
  if (!Array.isArray(value) || value.length > CODE_RUN_LIMITS.inputFiles) {
    return { kind: 'invalid', issue: 'set files to a list of up to 50 { path, file } entries' };
  }

  const files: CodeRunFileInput[] = [];

  for (const entry of value) {
    if (
      !isRecord(entry) ||
      Object.keys(entry).length !== 2 ||
      typeof entry['path'] !== 'string' ||
      typeof entry['file'] !== 'string' ||
      entry['file'] === ''
    ) {
      return {
        kind: 'invalid',
        issue: 'give each file a path and the ID of a file, and nothing else',
      };
    }

    files.push({ path: entry['path'], file: entry['file'] });
  }

  const problem = findPathProblem(files.map((file) => file.path));

  return problem === null ? { kind: 'valid', input: files } : { kind: 'invalid', issue: problem };
}

const PATH_PATTERN = /^[A-Za-z0-9._/-]+$/u;

function findPathProblem(paths: readonly string[]): string | null {
  for (const path of paths) {
    if (path.length > CODE_RUN_LIMITS.pathCharacters || !PATH_PATTERN.test(path)) {
      return `write the path ${path.slice(0, 40)} in at most 200 letters, digits, ".", "_", "-" and "/"`;
    }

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
