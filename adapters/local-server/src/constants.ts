// No other site may draw a page in a frame, where it could trick you into a press, and no shared
// cache may keep one.
export const PAGE_HEADERS = {
  'cache-control': 'private, no-store',
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
} as const;
