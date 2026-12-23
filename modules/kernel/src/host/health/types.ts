// One part of a running nixie that a health check asks about. A package gives it, and imports no
// feature to do so.
export interface HealthCheck {
  readonly part: string;
  readonly weight: 'required' | 'dependency' | 'advice';

  // 30 seconds when left out.
  readonly everyMs?: number;
  readonly check: (signal: AbortSignal) => Promise<PartReport>;
}

// Each text is a sentence of the check's own. It never quotes an error, a page or a person.
export type PartReport =
  | { readonly isReady: true; readonly note?: string }
  | { readonly isReady: false; readonly reason: string };
