import { listSchemaNodes } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

const UNIT = 'Ms';

// The names a model reads for the fields of an object's properties that hold a time, each under the
// field's own name. A model writes a date there, so the unit goes. A name that another field has
// already stays as it is.
export function pickShownNames(properties: unknown, root: unknown): ReadonlyMap<string, string> {
  const fields = isRecord(properties) ? properties : {};

  const names = new Map<string, string>();

  for (const [name, node] of Object.entries(fields)) {
    const shown = name.slice(0, -UNIT.length);

    if (
      name.endsWith(UNIT) &&
      shown !== '' &&
      !Object.hasOwn(fields, shown) &&
      isTimeNode(node, root)
    ) {
      names.set(name, shown);
    }
  }

  return names;
}

// A time, a time that may be null, or a list of times, through the references that lead to it. One
// that holds itself is no time.
function isTimeNode(schema: unknown, root: unknown, seen: readonly unknown[] = []): boolean {
  return listSchemaNodes(schema, root).some((node) => {
    if (!isRecord(node) || seen.includes(node)) {
      return false;
    }

    const isPartTime = (part: unknown) => isTimeNode(part, root, [...seen, node]);

    if (node['field'] === 'time' || isPartTime(node['items'])) {
      return true;
    }

    const listed = node['anyOf'];

    const branches = Array.isArray(listed)
      ? listed.filter((branch) => isRecord(branch) && branch['type'] !== 'null')
      : [];

    return branches.length > 0 && branches.every((branch) => isPartTime(branch));
  });
}
