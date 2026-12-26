export interface PackageSpec {
  readonly name: string;
  readonly version: string;
}

const NAME_PART = '[a-z0-9~-][a-z0-9._~-]*';
const NUMBER = String.raw`(?:0|[1-9]\d*)`;
const PRE_RELEASE_PART = `(?:${NUMBER}|\\d*[a-zA-Z-][0-9a-zA-Z-]*)`;

const SPEC = new RegExp(
  `^(?<name>(?:@${NAME_PART}/)?${NAME_PART})@(?<version>${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-${PRE_RELEASE_PART}(?:\\.${PRE_RELEASE_PART})*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?)$`,
  'u',
);

const MAX_NAME_CHARS = 214;

// The name and the exact version of a package such as chart.js@4.4.6, or null for any other text. Both
// go into an address as they are, so neither can hold a character that an address reads its own way.
export function parsePackageSpec(spec: string): PackageSpec | null {
  const groups = SPEC.exec(spec)?.groups;
  const name = groups?.['name'];
  const version = groups?.['version'];

  return name === undefined || version === undefined || name.length > MAX_NAME_CHARS
    ? null
    : { name, version };
}
