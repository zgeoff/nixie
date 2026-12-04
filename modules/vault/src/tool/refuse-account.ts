import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult } from '@heynixie/tools/definition';

// A refusal that changed nothing: the code and a sentence that says what happened and what to do
// next, with the origin or the fill report when the refusal has one
export function refuseAccount(
  code: string,
  message: string,
  fields: { readonly origin?: string; readonly report?: JSONObject | null } = {},
): DirectResult {
  return {
    result: {
      refused: {
        code,
        message,
        ...(fields.origin === undefined ? {} : { origin: fields.origin }),
        ...(fields.report === undefined || fields.report === null ? {} : { report: fields.report }),
      },
    },
    refusalCode: code,
  };
}
