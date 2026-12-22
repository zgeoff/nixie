import { isRecord } from '@zgeoff/std';

// The settings of a v1 task definition that change what its task does and that v2 has no match for,
// each as a phrase for the import's report. A setting at v1's own default is left out.
export function collectDroppedSettings(form: Readonly<Record<string, unknown>>): string[] {
  const model = form['model'];
  const step = form['step'];
  const skills = collectTexts(form['skills']);
  const destinations = collectTexts(form['destinations']);
  const connections = isRecord(form['connections']) ? Object.entries(form['connections']) : [];

  return [
    ...(typeof model === 'string'
      ? [`the model ${model}, since v2 sets no model for a single task`]
      : []),
    ...(skills.length > 0
      ? [`the skills ${skills.join(', ')}, since v2 keeps no list of skills for a task`]
      : []),
    ...(form['wakeable'] === true && form['context'] !== 'continuing'
      ? ['a message starting it between runs, since only an ongoing v2 task takes one']
      : []),
    ...(form['wakeable'] === false && form['context'] === 'continuing'
      ? ['holding a message for its next run, since a message can start an ongoing v2 task at once']
      : []),
    ...(isRecord(step) ? [`the step file ${String(step['file'])}, which v2 never runs`] : []),
    ...(destinations.length > 0
      ? [`the destinations ${destinations.join(', ')}, since v2 keeps no list of them for a task`]
      : []),
    ...(connections.length > 0
      ? [
          `the connections each tool was held to (${connections.map((entry) => formatConnections(entry)).join('; ')}), so in v2 each tool may use any`,
        ]
      : []),
    ...(form['report'] === 'none'
      ? ['sending no report, since every v2 task reports to the conversation']
      : []),
    ...(form['report'] === 'next_turn'
      ? ['holding its report for the next turn, since a v2 report wakes the conversation']
      : []),
    ...(form['reportShape'] === undefined || form['reportShape'] === null
      ? []
      : ['the fields its report must hold, since a v2 report is plain text']),
  ];
}

function collectTexts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
}

function formatConnections([tool, connections]: readonly [string, unknown]): string {
  const named = collectTexts(connections);

  return `${tool}: ${named.length === 0 ? 'none' : named.join(', ')}`;
}
