export interface FunctionPath {
  readonly area: string;
  readonly name: string;
}

// Where a script finds an operation: seed-trays.move-out is nixie.seedTrays.moveOut.
export function toFunctionPath(operation: string): FunctionPath {
  const dot = operation.indexOf('.');

  return { area: toCamel(operation.slice(0, dot)), name: toCamel(operation.slice(dot + 1)) };
}

function toCamel(name: string): string {
  return name.replaceAll(/[-.](?<letter>[a-z0-9])/giu, (_match, letter: string) =>
    letter.toUpperCase(),
  );
}
