import { match } from 'ts-pattern';
import type { CallEnd } from '../types.ts';

export interface ShownReport {
  readonly callID: string;
  readonly threadID: string;
  readonly minutes: number | string;
  readonly summary: string | null;
  readonly actions: readonly string[];
  readonly unheard?: readonly string[];

  // How the call ended. A report that an earlier release stored has none.
  readonly outcome?: {
    readonly endedBy: CallEnd | null;
    readonly ownerName: string;

    // A call that never connected has no words to point to.
    readonly wasLive: boolean;
  };
}

// What the thread of a call reads once it is over.
export function renderReport(report: ShownReport): string {
  const unheard = (report.unheard ?? []).map((words) => `\nCame too late for the call:\n${words}`);
  const record = `Every word is on the thread ${report.threadID}, which log_read opens.${unheard.join('')}`;
  const outcome = report.outcome;

  const ended =
    outcome === undefined ? '' : ` It ended ${renderEndedBy(outcome.endedBy, outcome.ownerName)}.`;

  if (outcome?.wasLive === false) {
    return `The call ${report.callID} never connected.${ended}`;
  }

  if (report.summary !== null) {
    return `Summary of the call ${report.callID}, ${String(report.minutes)} min long:\n${report.summary}\n${ended.trim()}${ended === '' ? '' : ' '}${record}`;
  }

  const actions = report.actions.length === 0 ? '' : ` What it did: ${report.actions.join('. ')}.`;
  const length = outcome === undefined ? '' : ` It was ${String(report.minutes)} min long.`;

  return `The call ${report.callID} ended with no summary.${ended}${length}${actions} ${record}`;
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
