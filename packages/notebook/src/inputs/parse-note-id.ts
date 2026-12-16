import type { Parsed } from '@heynixie/core';

export function parseNoteID(input: object, field = 'noteID'): Parsed<string> {
  const value: unknown =
    field in input ? Object.entries(input).find(([key]) => key === field)?.[1] : undefined;

  if (typeof value !== 'string' || value.trim() === '') {
    return {
      kind: 'invalid',
      issue: `set ${field} to the ID that notebook.write, notebook.list or notebook.find returned`,
    };
  }

  return { kind: 'valid', input: value.trim() };
}
