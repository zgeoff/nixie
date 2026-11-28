import { Environment } from '@marcbachmann/cel-js';
import {
  boundedLowerAsciiName,
  listReceiverFunctionName,
  maxConditionCallArguments,
  maxConditionDepth,
  maxConditionListElements,
  maxConditionLoweredUnits,
  maxConditionNodes,
  maxConditionTextUnits,
  timeParts,
  zonedFunctionNames,
} from './constants';
import { getZonedPart } from './get-zoned-part';
import { TooCostlyError } from './too-costly-error';

class ListReceiverError extends Error {
  override readonly name = 'ListReceiverError';

  readonly code = 'invalid_comprehension_range';
}

// The evaluation is synchronous, so one tally serves the one evaluation that runs.
let loweredUnits = 0;

// CEL settles `false && x` and `true || x` without the error of x, so a call that went over a limit
// is also recorded here, and the result is an error whatever value the condition gave.
let exceeded = false;

// Called before each evaluation, so its work counts from zero.
export function startConditionWork(): void {
  loweredUnits = 0;
  exceeded = false;
}

export function hasExceededConditionWork(): boolean {
  return exceeded;
}

// The environment registers no async function. Every name a condition reads is declared here, and
// an undeclared one fails the type check. The room in nodes and depth is for the receiver wrappers.
export function makeConditionEnvironment(wrapperRoom = 0): Environment {
  const environment = new Environment({
    unlistedVariablesAreDyn: false,
    limits: {
      maxAstNodes: maxConditionNodes + wrapperRoom,
      maxDepth: maxConditionDepth + wrapperRoom,
      maxListElements: maxConditionListElements,
      maxCallArguments: maxConditionCallArguments,
    },
  })
    .registerVariable('tool', 'string')
    .registerVariable('effects', 'list<string>')
    .registerVariable('context', 'string')
    .registerVariable('definition', 'string')
    .registerVariable('args', 'map<string, dyn>')
    .registerVariable('destinations', 'list<string>')
    .registerVariable('sources', 'list<string>')
    .registerVariable('now', 'google.protobuf.Timestamp');

  // The built-in methods of a timestamp with a zone depend on the host's zone, so a condition
  // that names a zone runs these in their place, as rewriteHostMethods arranges.
  for (const part of timeParts) {
    environment.registerFunction(
      `google.protobuf.Timestamp.${zonedFunctionNames[part]}(string): int`,
      (instant: Date, zone: string) => getZonedPart(instant, zone, part),
    );
  }

  // The built-in lowerAscii lowercases every character, so `İ` doubles in length once, and a
  // condition can repeat the call for each element of a list. A condition that names lowerAscii runs
  // this in its place, which stops at the first result or total past the limits.
  environment.registerFunction(`string.${boundedLowerAsciiName}(): string`, (text: string) => {
    loweredUnits += text.length;

    if (loweredUnits > maxConditionLoweredUnits) {
      exceeded = true;
      throw new TooCostlyError();
    }

    const lowered = text.toLowerCase();

    if (lowered.length > maxConditionTextUnits) {
      exceeded = true;
      throw new TooCostlyError();
    }

    return lowered;
  });

  environment.registerFunction(`${listReceiverFunctionName}(dyn): list<dyn>`, (value: unknown) => {
    if (!Array.isArray(value)) {
      throw new ListReceiverError();
    }

    const items: unknown[] = value;

    return items;
  });

  return environment;
}
