// An operation, or a part of its name, as a script writes it: seed-trays.move-out is seedTrays.moveOut.
export function toCamel(name: string): string {
  return name.replaceAll(/-[a-z]/gu, (found) => found.slice(1).toUpperCase());
}
