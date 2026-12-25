export interface ShownReport {
  readonly callID: string;
  readonly threadID: string;
  readonly minutes: number | string;
  readonly summary: string | null;
  readonly actions: readonly string[];
}

// What the conversation reads once a call is over.
export function renderReport(report: ShownReport): string {
  const record = `Every word is on the thread ${report.threadID}, which threads_read opens.`;

  if (report.summary !== null) {
    return `Summary of the call ${report.callID}, ${String(report.minutes)} min long:\n${report.summary}\n${record}`;
  }

  const actions = report.actions.length === 0 ? '' : ` What it did: ${report.actions.join('. ')}.`;

  return `The call ${report.callID} ended with no summary.${actions} ${record}`;
}
