import type { TimePart } from './types';

export const maxConditionChars = 1000;
export const maxConditionNodes = 100;
export const maxConditionDepth = 12;
export const maxConditionListElements = 50;
export const maxConditionCallArguments = 3;

// The library evaluates synchronously, so no timer can stop it. These bound the work instead.
export const maxInputListElements = 1000;
export const maxInputStringUnits = 262_144;
export const maxInputDepth = 32;

// Comparing 2 lists, or looking a value up in one, visits each value in them, and a macro repeats
// that for each of its 1,000 elements. A cap on all the values of the input bounds the comparison
// work of the condition. Timing found the worst condition under 2 seconds at this cap.
export const maxInputValues = 8192;

// lowerAscii copies its text, and `İ` lowercases to 2 units, so one call can double a text. A text
// of `İ` and its copy are then the longest the limit on a result lets through. Lowercasing 2-byte
// text costs about 4 ns a unit, so the total keeps the worst condition under a second.
export const maxConditionTextUnits = maxInputStringUnits;
export const maxConditionLoweredUnits = 2 ** 27;

// Each operand of `==`, `!=` and `in` costs the values it holds, because comparing 2 lists, or
// looking a value up in one, visits each of them. The evaluation counts them in total.
export const maxConditionComparedValues = 2 ** 24;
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

// The function that a macro's receiver passes through, so a map receiver fails the evaluation
// instead of looping over its keys.
export const boundedLowerAsciiName = 'boundedLowerAscii';
export const listReceiverFunctionName = 'listReceiver';

// The function that each operand of `==`, `!=` and `in` passes through, so the evaluation counts the
// values that a comparison visits.
export const comparedOperandFunctionName = 'comparedOperand';
