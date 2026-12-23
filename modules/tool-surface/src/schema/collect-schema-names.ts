import { isRecord } from '@zgeoff/std';

// Every property name, enum option and constant a schema declares, at any depth: the only words
// from a call that a refusal may repeat.
export function collectSchemaNames(node: unknown): ReadonlySet<string> {
  return new Set(collectNames(node));
}

function collectNames(node: unknown): readonly string[] {
  if (Array.isArray(node)) {
    return node.flatMap((item: unknown) => collectNames(item));
  }

  if (!isRecord(node)) {
    return [];
  }

  const properties = node['properties'];
  const options = node['enum'];
  const constant = node['const'];

  const own = [
    ...(isRecord(properties) ? Object.keys(properties) : []),
    ...(Array.isArray(options) ? options.filter((option) => typeof option === 'string') : []),
    ...(typeof constant === 'string' ? [constant] : []),
  ];

  return [...own, ...Object.values(node).flatMap((value) => collectNames(value))];
}
