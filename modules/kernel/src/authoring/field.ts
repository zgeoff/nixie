import { z } from 'zod';
import { SUBJECT_TYPE_NAME } from '../constants.ts';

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
    z.string().meta({ meaning: 'id', subjectType }).brand<Type>(),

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
      .meta({ meaning: 'subject', subjectTypes: [...subjectTypes] }),
  time: () => z.int().meta({ meaning: 'time' }),
  ownerText: () => z.string().meta({ meaning: 'owner-text' }),

  // Text nixie did not write, such as a program's output; a surface fences it before a model reads it.
  outsideText: () => z.string().meta({ meaning: 'outside-text' }),

  // A stored file, held by its ID and never by its bytes. isShown marks a picture the model sees at
  // once; it gets any other file's ID, name, type and size. The files service holds
  // every input to the types and the size.
  file: (rule: FileRule = {}) =>
    z.string().meta({
      meaning: 'file',
      ...(rule.types === undefined ? {} : { mediaTypes: [...rule.types] }),
      ...(rule.maxBytes === undefined ? {} : { maxBytes: rule.maxBytes }),
      ...(rule.isShown === undefined ? {} : { isShown: rule.isShown }),
    }),

  // Something to wait for, by the name of a trigger. A tool surface shows the triggers that its caller
  // may wait for now, each with what it can match.
  trigger: () =>
    z.object({ on: z.string(), match: z.json().default({}) }).meta({ meaning: 'trigger' }),
  limit: () =>
    z
      .object({
        name: z.string(),
        period: z.enum(['day', 'week', 'month', 'run']),
        limit: z.number(),
        spent: z.number(),
        resetsAtMs: z.int().nullable(),
      })
      .meta({ meaning: 'limit' }),
};

// Zod cannot carry a generic brand through parse, so a new subject's ID is branded here, by the
// type the kernel just checked it belongs to.
export function isSubjectID<const Type extends SubjectType>(
  id: string,
  type: Type,
): id is SubjectID<Type> {
  return id !== '' && type.includes('.');
}
