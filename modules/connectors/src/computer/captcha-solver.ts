// The port of a service that answers a widget a page shows in place of a person. The connector
// calls it with what the page shows; the adapter calls the service and returns its answer.

export interface CaptchaSolver {
  readonly solveWidget: (widget: SolveWidget) => Promise<WidgetSolution>;
}

export interface SolveWidget {
  // the family the page's widget belongs to, which the service names in its own terms
  readonly family: 'recaptcha_v2' | 'turnstile';

  // the sitekey the page's widget element names
  readonly siteKey: string;

  // the address of the page the widget sits on
  readonly pageURL: string;

  // how long the call waits for the service's answer before it gives up
  readonly waitMs: number;
}

export type WidgetSolution =
  | { readonly kind: 'solved'; readonly token: string }

  // the service's balance is out, so it answered no widget until it is topped up
  | { readonly kind: 'balance' }

  // the service refused the widget or answered no token
  | { readonly kind: 'failed' }

  // the service gave no answer inside the wait the caller set
  | { readonly kind: 'timeout' };
