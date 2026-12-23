// No other site may draw a page in a frame, where it could trick you into a press, and no shared
// cache may keep one. A frame in a page holds nixie's own pages alone, so a script in one can't move
// it on to another site's page.
export const PAGE_HEADERS = {
  'cache-control': 'private, no-store',
  'content-security-policy': "frame-ancestors 'none'; frame-src about: 'self'",
  'x-frame-options': 'DENY',
} as const;
