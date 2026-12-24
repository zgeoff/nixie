import { isRecord } from '@zgeoff/std';
import { toTexts } from './to-texts';

// What a v1 definition held its task to and the import can't hold it to in v2, each as a phrase for the
// report. Without them the task could do more than v1 let it, so it arrives paused.
export function collectLostHolds(
  form: Readonly<Record<string, unknown>>,
  operations: readonly string[],
): string[] {
  const skills = toTexts(form['skills']);
  const connections = isRecord(form['connections']) ? Object.entries(form['connections']) : [];

  return [
    ...(skills.length > 0 ? [`its list of skills (${skills.join(', ')})`] : []),

    // v1 gave a task no skill unless its definition listed some.
    ...(skills.length === 0 && operations.includes('skills.read')
      ? ['reading no skill, since its definition lists none']
      : []),
    ...(connections.length > 0
      ? [
          `the connections of each tool (${connections.map((entry) => formatConnections(entry)).join('; ')})`,
        ]
      : []),
  ];
}

function formatConnections([tool, connections]: readonly [string, unknown]): string {
  const named = toTexts(connections);

  return `${tool}: ${named.length === 0 ? 'none' : named.join(', ')}`;
}
