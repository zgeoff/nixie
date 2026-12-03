// The policy of the frame that shows a mail's HTML body. With no script, no remote request and no
// frame of its own, the markup of a stranger can only draw: styles may be inline, and an image
// must hold its own bytes.
const mailFramePolicy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

// The document of the frame: the policy, then the mail's markup. The policy comes first, so it
// binds everything that follows.
export function buildMailFrameDocument(html: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${mailFramePolicy}">${html}`;
}
