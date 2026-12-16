import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { MAX_BRIEF_CHARACTERS, MAX_NAME_CHARACTERS } from '../constants.ts';
import type { StartTaskInput } from '../types.ts';

export function parseStartTaskInput(input: unknown): Parsed<StartTaskInput> {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'send an object with name and brief' };
  }

  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  const brief = typeof input['brief'] === 'string' ? input['brief'].trim() : '';
  const tools = input['tools'];

  if (name === '' || name.length > MAX_NAME_CHARACTERS) {
    return {
      kind: 'invalid',
      issue: `set name to a short label of 1 to ${MAX_NAME_CHARACTERS} characters`,
    };
  }

  if (brief === '' || brief.length > MAX_BRIEF_CHARACTERS) {
    return {
      kind: 'invalid',
      issue: `set brief to the work the task does, in 1 to ${MAX_BRIEF_CHARACTERS} characters`,
    };
  }

  if (tools === undefined) {
    return { kind: 'valid', input: { name, brief } };
  }

  if (!Array.isArray(tools) || !tools.every((tool) => typeof tool === 'string')) {
    return { kind: 'invalid', issue: 'set tools to a list of tool names, or leave it out' };
  }

  return {
    kind: 'valid',
    input: { name, brief, tools: tools.filter((tool) => typeof tool === 'string') },
  };
}
