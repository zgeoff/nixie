export type Period = 'day' | 'week' | 'month';

// A budget that v1 held to when it stopped.
export interface V1Budget {
  readonly budgetID: string;

  // tool: and a tool's name, or spend for every model request.
  readonly counts: string;
  readonly limitMicros: number;
  readonly period: Period;
}
