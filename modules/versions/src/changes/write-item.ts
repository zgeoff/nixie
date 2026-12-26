import type { VersionsContext, VersionsWriter } from '../tx/types.ts';
import type { VersionsResult, WriteOptions } from '../types.ts';
import { parseChangeBody } from './parse-change-body.ts';
import { readApplied } from './read-applied.ts';

// A new item at version 1. Only the import entry starts an item later.
export interface ItemCall<Body> {
  readonly body: Body;
  readonly options: WriteOptions<string>;
}

export async function writeItem<Body>(
  writer: VersionsWriter<Body>,
  context: VersionsContext<Body>,
  call: ItemCall<Body>,
): Promise<VersionsResult<Body>> {
  const options = call.options;
  const parsed = parseChangeBody(context, call.body);

  if (parsed.kind === 'refused') {
    return { kind: 'refused', code: parsed.code, message: parsed.message };
  }

  const body = parsed.body;

  const refusal = await writer.check({
    kind: 'write',
    item: null,
    before: null,
    after: body,
    flag: null,
    undoes: null,
  });

  if (refusal !== null) {
    return { kind: 'refused', ...refusal };
  }

  const envelope = await writer.appendChange({
    change: 'write',
    itemID: null,
    version: 1,
    body: parsed.sealed,
    flag: null,
    flags: options.flags === undefined ? [] : [...new Set(options.flags)],
    undoes: null,
    references: options.references ?? [],
    clear: options.clear ?? {},
  });

  return readApplied(writer, context, envelope);
}
