import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, PAGE_SUBJECT_TYPE, SECRET_SUBJECT_TYPE } from '../constants.ts';
import type { FillAttempt } from './run-fill-attempt.ts';

type Pressed = Extract<FillAttempt, { readonly kind: 'pressed' }>;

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

  // Both are there only when the page stayed.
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
  change: z.object({ status: z.enum(['changed', 'stayed']), ...result }),
};

export function pickSignInStatus(
  pressed: Pick<Pressed, 'hasMoved' | 'hasPasswordField'>,
): 'next-step' | 'signed-in' | 'stayed' {
  if (!pressed.hasMoved) {
    return 'stayed';
  }

  return pressed.hasPasswordField ? 'next-step' : 'signed-in';
}

// What every fill that pressed its control answers. The message is for a page that stayed.
export function buildFillResult(pressed: Pressed, message: string) {
  const roles = pressed.fields.flatMap((one) =>
    one.isFilled && one.role !== null ? [one.role] : [],
  );

  return {
    filled: [...new Set(roles)],
    page: { address: pressed.address, text: pressed.text },
    ...(pressed.hasMoved ? {} : { message, fields: pressed.fields }),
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
