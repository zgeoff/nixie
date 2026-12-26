import type { Front, GuestAsk } from '@heynixie/computer-wire';

type ExpectedFront = Extract<GuestAsk, { kind: 'screen-click' }>['expect'];

export function isInFront(front: Front, expect: ExpectedFront): boolean {
  if (front.kind === 'browser') {
    return expect.kind === 'browser' && expect.tab === front.tab && expect.page === front.page;
  }

  return front.kind === 'other'
    ? expect.kind === 'other' && expect.window === front.window
    : expect.kind === 'terminal';
}
