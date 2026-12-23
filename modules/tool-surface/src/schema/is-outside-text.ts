import { isRecord } from '@zgeoff/std';

// The field mark on an output field that holds text from outside nixie, such as a program's output.
const OUTSIDE_TEXT_MARK = 'outside-text';

// true when the whole output is text nixie didn't write: the output itself, or every field of it,
// marked outside text. A union counts when every branch but null does. An output that mixes in
// nixie's own fields reaches the model as it is.
export function isOutsideText(node: unknown): boolean {
  if (!isRecord(node)) {
    return false;
  }

  if (node['field'] === OUTSIDE_TEXT_MARK) {
    return true;
  }

  const branches = [node['anyOf'], node['oneOf']]
    .flatMap((listed): readonly unknown[] => (Array.isArray(listed) ? listed : []))
    .filter((branch) => !isRecord(branch) || branch['type'] !== 'null');

  if (branches.length > 0) {
    return branches.every((branch) => isOutsideText(branch));
  }

  if (isRecord(node['items'])) {
    return isOutsideText(node['items']);
  }

  const properties = node['properties'];
  const fields = isRecord(properties) ? Object.values(properties) : [];

  return fields.length > 0 && fields.every((field) => isOutsideText(field));
}
