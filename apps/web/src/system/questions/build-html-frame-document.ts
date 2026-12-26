// The policy of the frame that shows HTML from a card. With no script, no remote request, no form and no
// frame of its own, the markup can only draw: styles may be inline, and an image must hold its own
// bytes.
const FRAME_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

// The document of a sandboxed frame that holds the card's HTML in a second sandboxed frame. Chrome
// checks a link that would navigate the inner frame against the outer document's frame policy, so
// the outer document allows no page of its own to load.
export function buildHTMLFrameDocument(html: string): string {
  const body = `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">${html}`;
  const source = body.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

  return (
    '<meta http-equiv="Content-Security-Policy" content="frame-src about:">' +
    '<iframe sandbox="" referrerpolicy="no-referrer" title="Content" ' +
    `style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="${source}"></iframe>`
  );
}
