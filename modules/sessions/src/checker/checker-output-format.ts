import type { JSONObject } from '@heynixie/wire/loop';

// The JSON Schema that a check's answer must fit on a harness whose guest takes one. The guest asks
// the Responses API for a strict schema, which it refuses with an optional field or an open object,
// so every field is required and the object is closed.
export const checkerOutputFormat: JSONObject = {
  type: 'object',
  properties: {
    reason: { type: 'string' },
    verdict: { type: 'string', enum: ['asserted', 'not_asserted', 'unsure'] },
  },
  required: ['reason', 'verdict'],
  additionalProperties: false,
};
