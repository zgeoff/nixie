import type { JSONObject } from '@heynixie/log/records';
import type { DirectResult, RegisteredTool, ResultSources } from '../types';
import { buildHiddenFields } from './build-hidden-fields';
import { buildMessage } from './build-message';
import { resultCeilingChars } from './result-ceiling-chars';
import type { Settled } from './types';

export function buildTypedResult(
  registered: RegisteredTool,
  typed: DirectResult,
  actionID: string | null,
  hasRun = false,
): Settled {
  const result = typed.result;

  // a result that reports its service's own failure holds that service's text, whatever the schema
  const checked = typed.isError === true ? null : registered.parseOutput(result);

  if (checked !== null && !checked.isValid) {
    const messageOptions = actionID === null ? {} : { actionID };

    return buildMessage(
      'error',
      `the tool ${registered.definition.name} returned a result outside its output schema: ${checked.errors}`,
      messageOptions,
    );
  }

  const size = JSON.stringify(result).length;

  if (size > resultCeilingChars && hasRun) {
    // the action already ran, so it is done, and the model must not run it again
    return buildDoneUnshown(registered, size, actionID);
  }

  if (size > resultCeilingChars) {
    const messageOptions = actionID === null ? {} : { actionID };

    return buildMessage(
      'error',
      `the tool ${registered.definition.name} returned a result of ${size.toLocaleString('en-US')} characters, which is more than the conversation can take. Call it again for less, such as a later part or narrower arguments.`,
      messageOptions,
    );
  }

  return {
    outcome: 'result',
    ...(typed.skillSighting === undefined ? {} : { skillsShown: [typed.skillSighting] }),
    actionID,
    sources: completeSources(registered.definition.declaration.results, result),
    content: buildResultFields(typed, result),
    reply: {
      kind: 'typed',
      result,
      images: typed.images ?? [],
      ...(typed.isError === undefined ? {} : { isError: true as const }),
    },
    ...(typed.endsTurn === undefined ? {} : { endsTurn: true as const }),
    ...(typed.refusalCode === undefined ? {} : { refusalCode: typed.refusalCode }),
    ...(typed.attachments === undefined ? {} : { attachments: typed.attachments }),
    ...(typed.writeBeside === undefined ? {} : { writeBeside: typed.writeBeside }),
  };
}

// The settled result of an action that ran and whose result is too long to show.
function buildDoneUnshown(
  registered: RegisteredTool,
  size: number,
  actionID: string | null,
): Settled {
  const result = { note: buildUnshownNote(registered.definition.name, size) };

  return {
    outcome: 'result',
    actionID,
    sources: { note: 'owner_data' },
    content: buildHiddenFields({ result }, undefined),
    reply: { kind: 'typed', result, images: [] },
  };
}

function buildUnshownNote(tool: string, size: number): string {
  return `the tool ${tool} ran, and its result of ${size.toLocaleString('en-US')} characters is more than the conversation can take, so it is not shown. Do not run it again.`;
}

// A field of the result that the declaration names no source for came from outside the tool's own
// code, so it counts as untrusted.
function completeSources(declared: ResultSources, result: JSONObject): ResultSources {
  const undeclared = Object.keys(result).filter((field) => !(field in declared));

  return {
    ...declared,
    ...Object.fromEntries(undeclared.map((field) => [field, 'untrusted' as const])),
  };
}

function buildResultFields(typed: DirectResult, result: JSONObject): JSONObject {
  return buildHiddenFields({ result: typed.record ?? result }, typed.hidden);
}
