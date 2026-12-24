import { isRecord } from '@zgeoff/std';

// The top-level arguments that an operation's JSON schema names, in any of its branches.
export function collectArgumentNames(schema: Readonly<Record<string, unknown>>): readonly string[] {
  const properties = isRecord(schema['properties']) ? Object.keys(schema['properties']) : [];

  const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key) => {
    const listed: unknown = schema[key];

    return Array.isArray(listed) ? listed.filter((branch) => isRecord(branch)) : [];
  });

  return [
    ...new Set([...properties, ...branches.flatMap((branch) => collectArgumentNames(branch))]),
  ];
}
