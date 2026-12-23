import type { JsonValue } from '@heynixie/kernel';

const PLAIN_KEY = /^[\w-]+$/u;

// The shape of a JSON value in one line. Keys are sorted, an array holds its distinct shapes, and
// the keys of an object at one of the dataKeys paths are written as one *. A path that ends in .** is
// data all the way down, so the whole value is written as *.
export function formatShape(value: JsonValue, path: string, dataKeys: readonly string[]): string {
  if (dataKeys.includes(`${path}.**`)) {
    return '*';
  }

  if (value === null) {
    return 'null';
  }

  if (isList(value)) {
    return `[${joinShapes(value.map((item) => formatShape(item, path, dataKeys)))}]`;
  }

  if (typeof value !== 'object') {
    return typeof value;
  }

  const fields = Object.entries(value)
    .toSorted(([first], [second]) => (first < second ? -1 : 1))
    .map(([key, field]) => [key, formatShape(field, `${path}.${key}`, dataKeys)] as const);

  if (fields.length > 0 && dataKeys.includes(path)) {
    return `{*:${joinShapes(fields.map(([, shape]) => shape))}}`;
  }

  const written = fields.map(
    ([key, shape]) => `${PLAIN_KEY.test(key) ? key : JSON.stringify(key)}:${shape}`,
  );

  return `{${written.join(',')}}`;
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function joinShapes(shapes: readonly string[]): string {
  return [...new Set(shapes)].toSorted().join('|');
}
