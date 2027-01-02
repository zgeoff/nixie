import { formatCallEnd } from './format-call-end.ts';
import type { CallEnd } from './types.ts';

const RECORD = String.raw`Every word is on the thread \S+, which log_read opens\.`;
const LATE = String.raw`(?<late>(?:\nCame too late for the call:\n[\s\S]*)?)`;

const SUMMARY = new RegExp(
  String.raw`^Summary of the call \S+, (?<minutes>\d+) min long:\n(?<summary>[\s\S]*)\n(?:It ended (?<end>.+)\. )?${RECORD}${LATE}$`,
  'u',
);

const NO_SUMMARY = new RegExp(
  String.raw`^The call \S+ ended with no summary\.(?: It ended (?<end>.+?)\. It was (?<minutes>\d+) min long\.)?(?: What it did: (?<actions>.+)\.)? ${RECORD}${LATE}$`,
  'u',
);

const NEVER_CONNECTED = /^The call \S+ never connected\. It ended (?<end>.+)\.$/u;
const RING_ENDED = /^The call \S+ ended (?<end>(?:when|because) .+)\.$/u;
const ANSWERED = /^.+ answered the call \S+\.$/u;
const UNREACHED = /^The ring of the call \S+ reached no browser, so .+ never saw it\./u;

// What a message of the calls feature says to you. nixie writes those messages for an agent, with the
// IDs that its tools take. null for words that it doesn't know.
export function describeCallMessage(text: string): string | null {
  const summary = SUMMARY.exec(text)?.groups;

  if (summary !== undefined) {
    return [
      `Summary of the call, ${summary['minutes'] ?? ''} min long:`,
      summary['summary'],
      ...describeEnd(summary['end']),
    ]
      .join('\n')
      .concat(summary['late'] ?? '');
  }

  const unsummed = NO_SUMMARY.exec(text)?.groups;

  if (unsummed !== undefined) {
    const minutes = unsummed['minutes'];
    const actions = unsummed['actions'];

    return [
      'The call ended with no summary.',
      ...describeEnd(unsummed['end']),
      ...(minutes === undefined ? [] : [`It was ${minutes} min long.`]),
      ...(actions === undefined ? [] : [`What it did: ${formatActions(actions)}.`]),
    ]
      .join(' ')
      .concat(unsummed['late'] ?? '');
  }

  const unconnected = NEVER_CONNECTED.exec(text)?.groups;

  if (unconnected !== undefined) {
    return ['The call never connected.', ...describeEnd(unconnected['end'])].join(' ');
  }

  const ring = RING_ENDED.exec(text)?.groups;

  if (ring !== undefined) {
    return formatCallEnd(parseEnd(ring['end'] ?? ''));
  }

  if (ANSWERED.test(text)) {
    return 'You answered the call.';
  }

  return UNREACHED.test(text) ? 'nixie rang, but the call reached no browser.' : null;
}

function describeEnd(end: string | undefined): readonly string[] {
  return end === undefined ? [] : [formatCallEnd(parseEnd(end))];
}

// The agent reads "you" for itself, and your name for you.
function parseEnd(end: string): CallEnd | null {
  if (end === 'when you hung up' || end === 'when the agent on the call hung up') {
    return 'nixie';
  }

  if (end.endsWith(' hung up')) {
    return 'you';
  }

  if (end.endsWith(' did not answer')) {
    return 'missed';
  }

  if (end.endsWith(' declined')) {
    return 'declined';
  }

  return end === 'because the connection dropped' ? 'dropped' : null;
}

const ACTION = /(?<count>\d+) (?<operation>\S+) ended as (?<state>[^.]+)/gu;

function formatActions(actions: string): string {
  return actions
    .replaceAll(
      ACTION,
      (_action, count: string, operation: string, state: string) =>
        `${operation} (${count} ${state})`,
    )
    .replaceAll('). ', '), ');
}
