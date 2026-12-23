import { z } from 'zod';
import { SUBJECT_TYPE_NAME } from '../constants.ts';
import { buildFileNoteCheck } from './build-file-note-check.ts';

export type SubjectType = `${string}.${string}`;

export type SubjectID<Type extends string> = string & z.$brand<Type>;

export interface FileRule {
  // media types, such as image/png, or a whole family, such as image/*
  readonly types?: readonly string[];
  readonly maxBytes?: number;
  readonly isShown?: true;
}

export const field = {
  id: <const Type extends SubjectType>(subjectType: Type) =>
    z.string().meta({ field: 'id', subjectType }).brand<Type>(),

  // A record of any feature, such as a cited source. A tool surface shows the model its short ID and
  // turns the short ID back into the record; an empty list takes every type.
  subject: (subjectTypes: readonly SubjectType[] = []) =>
    z
      .object({
        type: z
          .templateLiteral([z.string(), '.', z.string()])
          .refine((type) => SUBJECT_TYPE_NAME.test(type), {
            error: 'set type to a subject type, such as notes.note',
          }),
        id: z.string().min(1),
      })
      .refine(
        (ref) => subjectTypes.length === 0 || subjectTypes.some((type) => type === ref.type),
        {
          error: `set type to one of ${subjectTypes.join(', ')}`,
        },
      )
      .meta({ field: 'subject', subjectTypes: [...subjectTypes] }),
  time: () => z.int().meta({ field: 'time' }),

  // What to wait for: a trigger by its full name, and what to ask of it. A tool surface shows the
  // model each trigger the caller may wait for now, with the shape of its match.
  trigger: () => z.object({ on: z.string(), match: z.json() }).meta({ field: 'trigger' }),
  ownerText: () => z.string().meta({ field: 'owner-text' }),

  // Text nixie did not write, such as a program's output; a surface fences it before a model reads it.
  outsideText: () => z.string().meta({ field: 'outside-text' }),

  // Text a model wrote, such as a reminder's note, which a surface tells apart from the user's words.
  modelText: () => z.string().meta({ field: 'model-text' }),

  // A stored file, held by its ID and never by its bytes. isShown marks a picture the model sees at
  // once. The kernel holds no file, so nothing here enforces the types or the size.
  file: (rule: FileRule = {}) =>
    z
      .string()
      .check(
        buildFileNoteCheck({ mediaTypes: rule.types ?? null, maxBytes: rule.maxBytes ?? null }),
      )
      .meta({
        field: 'file',
        ...(rule.types === undefined ? {} : { mediaTypes: [...rule.types] }),
        ...(rule.maxBytes === undefined ? {} : { maxBytes: rule.maxBytes }),
        ...(rule.isShown === undefined ? {} : { isShown: rule.isShown }),
      }),
  limit: () =>
    z
      .object({
        name: z.string(),
        period: z.enum(['day', 'week', 'month', 'run']),
        limit: z.number(),
        spent: z.number(),
        resetsAtMs: z.int().nullable(),
      })
      .meta({ field: 'limit' }),
};

// Zod cannot carry a generic brand through parse, so a new subject's ID is branded here, by the
// type the kernel just checked it belongs to.
export function isSubjectID<const Type extends SubjectType>(
  id: string,
  type: Type,
): id is SubjectID<Type> {
  return id !== '' && type.includes('.');
}
