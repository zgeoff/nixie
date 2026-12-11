// Every error code that the procedures under a contract node declare, once per procedure.
export function collectDeclaredCodes(node: unknown): string[] {
  if (node === null || typeof node !== 'object') {
    return [];
  }

  if ('~orpc' in node) {
    const definition = node['~orpc'];

    return definition !== null && typeof definition === 'object' && 'errorMap' in definition
      ? Object.keys(definition.errorMap ?? {})
      : [];
  }

  return Object.values(node).flatMap((child) => collectDeclaredCodes(child));
}
