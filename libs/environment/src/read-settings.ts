import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { findClosestName } from './find-closest-name.ts';

// A name that starts with the prefix and is no setting. Its fields go into a log line as they are, and
// none holds its value.
export interface UnknownKey {
  readonly key: string;

  // What to do about it, such as the name it most likely stands for.
  readonly hint?: string;
}

interface ReadParts<Settings> {
  // What was read, with each refused setting taken as left out, for a command that goes on.
  readonly settings: Settings;

  // Each name that it read nothing from, sorted, for a warning. None stops a program.
  readonly unknownKeys: readonly UnknownKey[];
}

export type SettingsRead<Settings> =
  | ({ readonly kind: 'read' } & ReadParts<Settings>)
  | ({
      readonly kind: 'refused';

      // One line for each setting refused, ready to print. No line holds a value.
      readonly lines: readonly string[];
    } & ReadParts<Settings>);

interface SettingsSource<Schema extends z.ZodObject> {
  readonly env: Readonly<Record<string, string | undefined>>;

  // What every setting's name starts with, such as NIXIE_. Any other variable is left alone.
  readonly prefix: string;

  // Its keys are the settings' full names, it requires none of them, and each of its checks covers
  // one setting, so that dropping a refused one always leaves a readable rest. Each message completes
  // a sentence that starts with the name, and never repeats the value.
  readonly schema: Schema;

  // The hint for a name that something else reads, by that name.
  readonly elsewhere: Readonly<Record<string, string>>;
}

const SERVICE_LINKS_FIX = 'set enableServiceLinks: false on the pod';

// Reads every variable that starts with the prefix, refuses each one the schema can't read, and lists
// each one it doesn't know. An empty value counts as left out.
export function readSettings<Schema extends z.ZodObject>(
  source: SettingsSource<Schema>,
): SettingsRead<z.output<Schema>> {
  const known = Object.keys(source.schema.shape);

  const given = Object.entries(source.env).flatMap(([name, value]) =>
    name.startsWith(source.prefix) && value !== undefined && value !== ''
      ? [[name, value] as const]
      : [],
  );

  const unknownKeys = given
    .filter(([name]) => !known.includes(name))
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([name, value]) => buildUnknownKey(name, value, source));

  const values = new Map(given.filter(([name]) => known.includes(name)));

  const parsed = source.schema.safeParse(Object.fromEntries(values));

  if (parsed.success) {
    return { kind: 'read', settings: parsed.data, unknownKeys };
  }

  const badMessages = new Map(
    parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
  );

  const lines = [...badMessages].map(([name, message]) =>
    isServicePort(name, values.get(name) ?? '')
      ? `refused bad-setting: ${name} holds an address that Kubernetes adds: ${SERVICE_LINKS_FIX}`
      : `refused bad-setting: ${name} ${message}`,
  );

  const rest = source.schema.safeParse(
    Object.fromEntries([...values].filter(([name]) => !badMessages.has(name))),
  );

  invariant(rest.success, 'the schema of the settings refuses an environment that leaves some out');

  return { kind: 'refused', lines, settings: rest.data, unknownKeys };
}

function buildUnknownKey(
  name: string,
  value: string,
  source: Pick<SettingsSource<z.ZodObject>, 'prefix' | 'schema' | 'elsewhere'>,
): UnknownKey {
  const reason = source.elsewhere[name];

  if (reason !== undefined) {
    return { key: name, hint: reason };
  }

  if (isServiceName(name) || isServicePort(name, value)) {
    return { key: name, hint: `Kubernetes adds it: ${SERVICE_LINKS_FIX}` };
  }

  const closest = findClosestName(
    name.slice(source.prefix.length),
    Object.keys(source.schema.shape).map((known) => known.slice(source.prefix.length)),
  );

  return closest === null
    ? { key: name }
    : { key: name, hint: `did you mean ${source.prefix}${closest}?` };
}

// Kubernetes adds these names to each pod, for every service in the pod's namespace.
function isServiceName(name: string): boolean {
  return /_SERVICE_(?:HOST|PORT(?:_.+)?)$|_PORT_\d+_(?:TCP|UDP|SCTP)(?:_(?:PROTO|PORT|ADDR))?$/u.test(
    name,
  );
}

// Kubernetes also sets <service>_PORT, to an address such as tcp://10.0.0.7:80.
function isServicePort(name: string, value: string): boolean {
  return name.endsWith('_PORT') && /^(?:tcp|udp|sctp):\/\//u.test(value);
}
