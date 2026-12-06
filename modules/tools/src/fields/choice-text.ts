import { z } from 'zod';

// A string that is one of a list that only the running server knows, such as the models that a
// deployment offers. The derived schema states the list as `enum`, which stays an enum when the
// list holds one value.
export function choiceText(values: readonly string[]): z.ZodString {
  return z
    .string()
    .superRefine((text, context) => {
      if (!values.includes(text)) {
        context.addIssue({ code: 'invalid_value', values: [...values], input: text });
      }
    })
    .meta({ enum: [...values] });
}
