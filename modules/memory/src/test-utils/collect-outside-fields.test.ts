import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { collectOutsideFields } from './collect-outside-fields.ts';

test('it gives the path of each field marked as text from outside, in lists and unions too', () => {
  const bed = z.object({ label: field.outsideText(), width: z.int() });
  const note = field.outsideText().nullable();
  const schema = z.object({ name: z.string(), note, beds: z.array(bed) });

  expect(collectOutsideFields(z.toJSONSchema(schema), '')).toStrictEqual(['.note', '.beds.label']);
});
