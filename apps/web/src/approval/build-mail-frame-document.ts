// The policy of the frame that shows a mail's HTML body. With no script, no remote request, no form
// and no frame of its own, the markup of a stranger can only draw: styles may be inline, and an
// image must hold its own bytes.
const mailFramePolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

// The document of the frame: the policy, then the mail's markup. The policy comes first, so it
// binds everything that follows. A link in the markup cannot take the frame anywhere, because the
// page that holds the card allows no frame source but `about:`, as `make-web-fetch.ts` sets.
export function buildMailFrameDocument(html: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${mailFramePolicy}">${html}`;
}
