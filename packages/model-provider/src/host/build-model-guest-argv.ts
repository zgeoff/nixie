import { MODEL_GUEST_ENVIRONMENT } from '../protocol/constants.ts';

// The provider package reads keys, headers and log settings from the environment as its modules
// load, before the guest's own code runs. So a shell clears the sandbox's environment and starts
// the guest with only the listed variables that the sandbox set, plus the guest's marker.
const LAUNCH_SCRIPT = [
  `for name in ${MODEL_GUEST_ENVIRONMENT.variableNames.join(' ')}; do`,
  String.raw`  eval "isSet=\${$name+1}"`,
  String.raw`  if [ -n "$isSet" ]; then eval "value=\$$name"; set -- "$name=$value" "$@"; fi`,
  'done',
  'exec env -i "$@"',
].join('\n');

// Bun loads a .env file from the working folder, which the sandbox can write, so the flag that
// stops it goes straight after Bun, before the entry, where Bun would hand it to the guest instead.
export function buildModelGuestArgv(bunPath: string, entryPath: string): readonly string[] {
  const marker = MODEL_GUEST_ENVIRONMENT.marker;

  return [
    'sh',
    '-c',
    LAUNCH_SCRIPT,
    'sh',
    `${marker.name}=${marker.value}`,
    bunPath,
    '--no-env-file',
    entryPath,
  ];
}
