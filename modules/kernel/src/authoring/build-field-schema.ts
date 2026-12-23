import invariant from 'tiny-invariant';
import { z } from 'zod';
import { FILE_NOTE_CHECK, UNSEEN_KEYWORD } from '../constants.ts';

// The JSON Schema of a zod type for a walk over a value: the input as it was sent, or the output as
// the parser gives it. Each node notes what the type does that JSON Schema can't say, such as a
// refine, so the walk never takes a branch for certain when the parser may refuse it.
export function buildFieldSchema(
  type: z.ZodType,
  io: 'input' | 'output',
): Readonly<Record<string, unknown>> {
  return z.toJSONSchema(type, {
    io,
    unrepresentable: () => ({ [UNSEEN_KEYWORD]: 'anything' }),
    override: (ctx) => {
      checkTemplate(ctx.zodSchema);

      const unseen = findUnseen(ctx.zodSchema, io);

      if (unseen !== null && ctx.jsonSchema[UNSEEN_KEYWORD] !== 'anything') {
        ctx.jsonSchema[UNSEEN_KEYWORD] = unseen;
      }
    },
  });
}

// A template literal reads its parts as one pattern, so no field in it ever takes a value of its own.
function checkTemplate(type: z.core.$ZodTypes): void {
  const def = getDef(type);
  const parts = def.type === 'template_literal' ? def.parts : [];

  const isHoldingFile = parts.some(
    (part) =>
      part instanceof z.core.$ZodType &&
      JSON.stringify(z.toJSONSchema(part, { unrepresentable: 'any' })).includes('"field":"file"'),
  );

  invariant(!isHoldingFile, 'take a file in a field of its own, never inside a template literal');
}

interface ZodPart {
  readonly _zod: { readonly def: unknown };
}

function getDef<Part extends ZodPart>(part: Part): Part['_zod']['def'] {
  // oxlint-disable-next-line no-underscore-dangle -- zod keeps a part's definition under this name
  return part._zod.def;
}

// The checks that JSON Schema can say, each with a keyword, and the one that refuses nothing.
const SEEN_CHECKS: ReadonlySet<string> = new Set([
  'greater_than',
  'less_than',
  'multiple_of',
  'number_format',
  'min_length',
  'max_length',
  'length_equals',
  'string_format',
  FILE_NOTE_CHECK,
]);

function findUnseen(type: z.core.$ZodTypes, io: 'input' | 'output'): 'narrows' | 'anything' | null {
  const def = getDef(type);
  const checks = (def.checks ?? []).map((check) => getDef(check).check);
  const isCoerced = 'coerce' in def && def.coerce === true;
  const isLooseRecord = def.type === 'record' && def.mode === 'loose';
  const isPreprocessed = def.type === 'pipe' && getDef(def.in).type === 'transform';

  // Each may take a value of another type than it says, or change the value after its checks.
  const isLoose =
    def.type === 'catch' ||
    isLooseRecord ||
    checks.includes('overwrite') ||
    (io === 'input' && (isCoerced || isPreprocessed));

  if (isLoose) {
    return 'anything';
  }

  return def.type === 'pipe' || checks.some((check) => !SEEN_CHECKS.has(check)) ? 'narrows' : null;
}
