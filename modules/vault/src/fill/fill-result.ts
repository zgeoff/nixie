import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, PAGE_SUBJECT_TYPE, SECRET_SUBJECT_TYPE } from '../constants.ts';
import type { PressedFill } from './run-fill-attempt.ts';

const filledField = z.object({
  control: z.string(),
  role: z.string().nullable(),
  isFilled: z.boolean(),

  // why it takes nothing
  skipped: z.string().nullable(),
});

const result = {
  // the kinds of field that got a value
  filled: z.array(z.string()).readonly(),
  page: z.object({ address: field.outsideText(), text: field.outsideText() }),

  // Both are there only when nixie can't tell that the site took what was typed.
  message: z.string().exactOptional(),
  fields: z.array(filledField).readonly().exactOptional(),
};

export const fillResult = {
  signIn: z.object({ status: z.enum(['signed-in', 'next-step', 'stayed']), ...result }),
  signUp: z.object({
    status: z.enum(['signed-in', 'next-step', 'stayed']),
    entryID: z.string().meta({ field: 'id', subjectType: ENTRY_SUBJECT_TYPE }),
    isPending: z.boolean(),
    ...result,
  }),
  change: z.object({ status: z.enum(['changed', 'next-step', 'stayed']), ...result }),
};

export function hasSentPassword(pressed: Pick<PressedFill, 'fields'>): boolean {
  return pressed.fields.some(
    (one) => one.isFilled && (one.role === 'password' || one.role === 'new-password'),
  );
}

// A site that saves a form in place loads no other page, so there the password field has to go.
export function hasLeftForm(
  pressed: Pick<PressedFill, 'fields' | 'hasMoved' | 'hasPasswordField'>,
): boolean {
  return pressed.hasMoved || (hasSentPassword(pressed) && !pressed.hasPasswordField);
}

export function pickSignInStatus(
  pressed: Pick<PressedFill, 'fields' | 'hasMoved' | 'hasPasswordField'>,
): 'next-step' | 'signed-in' | 'stayed' {
  if (!hasLeftForm(pressed)) {
    return 'stayed';
  }

  return pressed.hasPasswordField ? 'next-step' : 'signed-in';
}

// What every fill that pressed its control answers. The message says what to do when nixie can't tell
// that the site took what was typed, and is null otherwise.
export function buildFillResult(pressed: PressedFill, message: string | null) {
  const roles = pressed.fields.flatMap((one) =>
    one.isFilled && one.role !== null ? [one.role] : [],
  );

  return {
    filled: [...new Set(roles)],
    page: { address: pressed.address, text: pressed.text },
    ...(message === null ? {} : { message, fields: pressed.fields }),
  };
}

const LEFT_OUT: ReadonlySet<string> = new Set([PAGE_SUBJECT_TYPE, SECRET_SUBJECT_TYPE]);

// The page of a failed fill is kept for a while beside the result, and the result says nothing of it.
// The result draws nothing from the password either, so activity lists neither as a source.
export function listResultSources(
  _output: unknown,
  reads: readonly SubjectRef[],
): readonly SubjectRef[] {
  return reads.filter((read) => !LEFT_OUT.has(read.type));
}
