import type { TimePart } from './types.ts';

export const maxConditionChars = 1000;
export const maxConditionNodes = 100;
export const maxConditionDepth = 12;
export const maxConditionListElements = 50;
export const maxConditionCallArguments = 3;

// The library evaluates synchronously, so no timer can stop it. These and the limits on the condition
// bound the work instead, because a loop body reads only its element. The costliest condition found,
// 56 calls of lowerAscii over the largest text, takes about 200 ms.
export const maxInputListElements = 1000;
export const maxInputStringUnits = 262_144;
export const maxInputDepth = 32;
export const maxInputValues = 8192;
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
export const listReceiverFunctionName = 'listReceiver';
