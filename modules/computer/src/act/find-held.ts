import type { PageChecks } from '../types.ts';
import type { ActRefused } from './types.ts';

// Why an act or a picture must wait while a page holds a card or a password that nixie typed, or null
// when it may go. A null page is the whole screen.
export function findHeld(
  checks: PageChecks,
  page: string | null,
  wants: 'act' | 'picture',
): ActRefused | null {
  const reason = wants === 'act' ? checks.findTabRefusal(page) : checks.findPictureRefusal(page);

  return reason === null
    ? null
    : {
        kind: 'refused',
        reason: 'page-held',
        message: `${reason} You can still read the page's words with computer_browser_read.`,
        page: null,
      };
}
