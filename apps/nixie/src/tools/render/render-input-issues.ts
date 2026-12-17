import type { Issue } from '@heynixie/kernel';

// The refusal text for input that failed its schema. It repeats only the names the schema declares,
// never a key or value the call sent, because those may be text from outside nixie.
export function renderInputIssues(issues: readonly Issue[], names: ReadonlySet<string>): string {
  return issues
    .map((issue) => `${renderPath(issue.path, names)} ${renderMessage(issue, names)}`)
    .join('; ');
}

function renderPath(path: Issue['path'], names: ReadonlySet<string>): string {
  const segments = path.map((segment) =>
    typeof segment === 'number' || names.has(segment) ? String(segment) : '(a field it lacks)',
  );

  return ['input', ...segments].join('.');
}

const QUOTED = /"(?<inner>[^"]*)"/gu;

// A message about an unknown key quotes the key the call sent, so it is never repeated. Any other
// message is kept only when each quoted word in it is a name the schema declares.
function renderMessage(issue: Issue, names: ReadonlySet<string>): string {
  if (issue.code === 'unrecognized_keys' || issue.message.startsWith('Unrecognized key')) {
    return 'has a field it lacks';
  }

  const quoted = [...issue.message.matchAll(QUOTED)].map((found) => found.groups?.['inner'] ?? '');
  const unquoted = issue.message.replaceAll(QUOTED, '');

  return quoted.every((inner) => names.has(inner)) && !unquoted.includes('"')
    ? issue.message
    : 'is not valid';
}
