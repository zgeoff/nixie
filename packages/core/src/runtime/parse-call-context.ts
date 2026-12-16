import type { CallContext, Parsed } from '../types.ts';

// Takes only the keys core knows, each a non-empty string, frozen, so every rule reads one shape
// from a client and from a hold.
export function parseCallContext(value: unknown): Parsed<CallContext> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { kind: 'invalid', issue: 'set the call context to an object with taskID or jobID' };
  }

  const fields: Readonly<Record<string, unknown>> = { ...value };
  const unknown = Object.keys(fields).find((key) => key !== 'taskID' && key !== 'jobID');

  if (unknown !== undefined) {
    return { kind: 'invalid', issue: `the call context takes taskID and jobID, not ${unknown}` };
  }

  const taskID = fields['taskID'];
  const jobID = fields['jobID'];

  if (!isOptionalID(taskID) || !isOptionalID(jobID)) {
    return {
      kind: 'invalid',
      issue: 'set taskID and jobID to non-empty strings, or leave them out',
    };
  }

  return {
    kind: 'valid',
    input: Object.freeze({
      ...(taskID === undefined ? {} : { taskID }),
      ...(jobID === undefined ? {} : { jobID }),
    }),
  };
}

function isOptionalID(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value !== '');
}
