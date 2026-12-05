import type { ComputerReply } from '@heynixie/wire/computer';

// The refusal of a picture of a tab, or an act on it, while it holds a filled card
export function refuseFilledTab(): ComputerReply {
  return {
    kind: 'failed',
    ok: false,
    reason: 'filled_tab',
    message:
      'a tab holds a filled card, and a picture or an act on it could show or send the card, so screenshots, scrolls, clicks, fills and downloads are off until the payment ends. computer.browser_read still reads the page',
  };
}
