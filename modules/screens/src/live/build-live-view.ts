import type { ScenePage } from '@heynixie/screen-page';
import type { LiveView, ViewReport } from './types.ts';

export interface ReportedView {
  readonly report: ViewReport;

  // the page that the tab was last sent for the shown thing, or null
  readonly page: ScenePage | null;

  // what the same open page reported before, or null
  readonly held: LiveView | null;
  readonly nowMs: number;
}

// An open page with the revision and the inputs that it holds. Its ID is new after each load, so its
// revision never changes. A report can name older inputs than the scene, for which only an earlier
// report tells what they were.
export function buildLiveView(reported: ReportedView): LiveView {
  const report = reported.report;
  const held = reported.held;
  const sent = reported.page?.inputKey === report.inputKey ? reported.page : null;
  const heldInputs = held?.inputKey === report.inputKey ? held.inputs : null;

  return {
    ...report,
    revision: held?.revision ?? sent?.revision ?? null,
    inputs: heldInputs ?? sent?.inputs ?? null,
    atMs: reported.nowMs,
  };
}
