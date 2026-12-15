import {
  FORBIDDEN_KEYS,
  MAX_DATA_CHARACTERS,
  MAX_DATA_DEPTH,
  MAX_DATA_ITEMS,
  MAX_STRING_LENGTH,
} from './constants.ts';
import { ProgramError } from './program-error.ts';

// Plain data is the only kind of value a program can hold. Objects have a null prototype, so a
// property read finds only the program's own data and never a host method.
export type Data = null | undefined | boolean | number | string | Data[] | DataObject;

// Copies a value from the host into program data. Refuses anything that is not plain data, such
// as a function, a class instance, a Date, an accessor or a cycle. Reads only own data properties,
// so no host getter or method runs during the copy.
export function toData(value: unknown, source: string): Data {
  return copy(value, 0, {
    source,
    budget: { items: 0, characters: 0, prototype: null },
    seen: new Set(),
  });
}

// Copies program data into ordinary objects for the host, so validators see normal objects. The
// copy expands shared references and counts every value, so a program that nests one array in
// itself many times over cannot hand the host an exponentially large value.
export function toHostValue(value: Data, source: string): unknown {
  return copy(value, 0, {
    source,
    budget: { items: 0, characters: 0, prototype: Object.prototype },
    seen: new Set(),
  });
}

export interface DataObject {
  [key: string]: Data;
}

// Makes an empty object with the given prototype, without an untyped Object.create result.
export function createDataObject(prototype: object | null): DataObject {
  const created: DataObject = {};

  Object.setPrototypeOf(created, prototype);

  return created;
}

interface Budget {
  items: number;
  characters: number;
  prototype: object | null;
}

interface CopyState {
  source: string;
  budget: Budget;
  seen: Set<object>;
}

function copy(value: unknown, depth: number, state: CopyState): Data {
  const source = state.source;
  const budget = state.budget;
  const seen = state.seen;

  charge(budget, 1, 0, source);

  if (depth > MAX_DATA_DEPTH) {
    throw new ProgramError('limit', `${source} nests deeper than ${MAX_DATA_DEPTH} levels`);
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'number'
  ) {
    return value;
  }

  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      throw new ProgramError(
        'limit',
        `${source} has a string longer than ${MAX_STRING_LENGTH} characters`,
      );
    }

    charge(budget, 0, value.length, source);

    return value;
  }

  if (typeof value !== 'object') {
    throw new ProgramError('fault', `${source} is not plain data (${typeof value})`);
  }

  if (seen.has(value)) {
    throw new ProgramError('fault', `${source} contains a cycle`);
  }

  seen.add(value);

  try {
    const prototype: unknown = Object.getPrototypeOf(value);

    if (Array.isArray(value) && prototype === Array.prototype) {
      const length = readOwnValue(value, 'length', source);

      if (typeof length !== 'number') {
        throw new ProgramError('fault', `${source} has an array with no length`);
      }

      charge(budget, length, 0, source);

      const items: Data[] = [];

      for (let index = 0; index < length; index += 1) {
        const item = copy(readOwnValue(value, String(index), source), depth + 1, state);

        items.push(item);
      }

      return items;
    }

    if (prototype !== Object.prototype && prototype !== null) {
      throw new ProgramError('fault', `${source} is not plain data (a class instance)`);
    }

    const result = createDataObject(budget.prototype);
    const keys = Object.keys(value);

    charge(budget, keys.length, 0, source);

    for (const key of keys) {
      if (FORBIDDEN_KEYS.has(key)) {
        continue;
      }

      charge(budget, 0, key.length, source);

      result[key] = copy(readOwnValue(value, key, source), depth + 1, state);
    }

    return result;
  } finally {
    seen.delete(value);
  }
}

function charge(budget: Budget, items: number, characters: number, source: string): void {
  budget.items += items;
  budget.characters += characters;

  if (budget.items > MAX_DATA_ITEMS) {
    throw new ProgramError('limit', `${source} holds more than ${MAX_DATA_ITEMS} values`);
  }

  if (budget.characters > MAX_DATA_CHARACTERS) {
    throw new ProgramError(
      'limit',
      `${source} holds more than ${MAX_DATA_CHARACTERS} characters of text`,
    );
  }
}

// A missing index reads as undefined, as JSON would give null; a getter is refused unrun.
function readOwnValue(value: object, key: string, source: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);

  if (descriptor === undefined) {
    return undefined;
  }

  if (!('value' in descriptor)) {
    throw new ProgramError('fault', `${source} has an accessor property ${key}`);
  }

  return descriptor.value;
}
