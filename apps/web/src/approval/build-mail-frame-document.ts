// The policy of the frame that shows a mail's HTML body. With no script, no remote request, no form
// and no frame of its own, the markup of a stranger can only draw: styles may be inline, and an
// image must hold its own bytes.
const mailFramePolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

// Chrome checks a link that would navigate the mail against the parent document's frame
// policy. Keep that parent local to the card so the app can still load pages in Device view.
export function buildMailFrameDocument(html: string): string {
  const body = `<meta http-equiv="Content-Security-Policy" content="${mailFramePolicy}">${html}`;
  const source = body.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

  return (
    '<meta http-equiv="Content-Security-Policy" content="frame-src about:">' +
    '<iframe sandbox="" referrerpolicy="no-referrer" title="Mail body" ' +
    `style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="${source}"></iframe>`
  );
}
