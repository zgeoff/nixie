import type { TimePart } from './types.ts';

export const maxConditionChars = 1000;
export const maxConditionNodes = 100;
export const maxConditionDepth = 12;
export const maxConditionListElements = 50;
export const maxConditionCallArguments = 3;

// The library evaluates synchronously, so no timer can stop it. These bound the work instead.
export const maxInputListElements = 1000;
export const maxInputStringUnits = 262_144;
export const maxInputDepth = 32;

// A loop body reads only its element, so a condition does each costly step a bounded number of times
// outside the loop. These 2 budgets are a backstop: each is about 4 full passes over the largest
// legal input, which holds 8,192 values and 262,144 units of text.
export const maxInputValues = 8192;
export const maxConditionLoweredUnits = 2 ** 20;

// Each operand of `==`, `!=` and `in` costs the values it holds. This covers a loop over the largest
// list that looks each element up in the largest literal list: 1,000 times 51 values.
export const maxConditionComparedValues = 2 ** 16;
export const timeParts: readonly TimePart[] = ['hour', 'minute', 'weekday', 'day', 'month', 'year'];

// The names of the functions that read each part of a timestamp in a zone, apart from the host.
export const zonedFunctionNames: Readonly<Record<TimePart, string>> = {
  hour: 'zonedHour',
  minute: 'zonedMinute',
  weekday: 'zonedWeekday',
  day: 'zonedDay',
  month: 'zonedMonth',
  year: 'zonedYear',
};

// The names of the functions that read each part of a timestamp in the configured zone, for a time
// method that names no zone.
export const localFunctionNames: Readonly<Record<TimePart, string>> = {
  hour: 'localHour',
  minute: 'localMinute',
  weekday: 'localWeekday',
  day: 'localDay',
  month: 'localMonth',
  year: 'localYear',
};

// The function that a macro's receiver passes through, so a map receiver fails the evaluation
// instead of looping over its keys.
export const boundedLowerAsciiName = 'boundedLowerAscii';
export const listReceiverFunctionName = 'listReceiver';

// The function that each operand of `==`, `!=` and `in` passes through, so the evaluation counts the
// values that a comparison visits.
export const comparedOperandFunctionName = 'comparedOperand';
