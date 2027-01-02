import { match } from 'ts-pattern';
import type { CallEnd } from '../types.ts';

interface ShownReport {
  readonly callID: string;
  readonly threadID: string;
  readonly minutes: number;
  readonly summary: string | null;
  readonly actions: readonly string[];
  readonly unheard: readonly string[];

  // How the call ended.
  readonly outcome: {
    readonly endedBy: CallEnd | null;
    readonly ownerName: string;

    // A call that never connected has no words to point to.
    readonly wasLive: boolean;
  };
}

// What the thread of a call reads once it is over. The web client finds the parts of this text by its
// words, to show them without the IDs, so the two change together.
export function renderReport(report: ShownReport): string {
  const unheard = report.unheard.map((words) => `\nCame too late for the call:\n${words}`);
  const record = `Every word is on the thread ${report.threadID}, which log_read opens.${unheard.join('')}`;
  const outcome = report.outcome;
  const ended = `It ended ${renderEndedBy(outcome.endedBy, outcome.ownerName)}.`;

  if (!outcome.wasLive) {
    return `The call ${report.callID} never connected. ${ended}`;
  }

  if (report.summary !== null) {
    return `Summary of the call ${report.callID}, ${String(report.minutes)} min long:\n${report.summary}\n${ended} ${record}`;
  }

  const actions = report.actions.length === 0 ? '' : ` What it did: ${report.actions.join('. ')}.`;

  return `The call ${report.callID} ended with no summary. ${ended} It was ${String(report.minutes)} min long.${actions} ${record}`;
}

function renderEndedBy(endedBy: CallEnd | null, ownerName: string): string {
  return match(endedBy)
    .with('you', () => `when ${ownerName} hung up`)
    .with('nixie', () => 'when the agent on the call hung up')
    .with('missed', () => `because ${ownerName} did not answer`)
    .with('declined', () => `because ${ownerName} declined`)
    .with('dropped', null, () => 'because the connection dropped')
    .exhaustive();
}
