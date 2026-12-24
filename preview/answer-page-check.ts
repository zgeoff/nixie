export interface PreviewNixie {
  readonly url: string;

  // A fresh code from `nixie enrol-code`, which only the host can run.
  readonly issueCode: () => Promise<string>;
}

// Signs in the browser that asks the preview for a page, unless nixie knows its session. It enrols
// the browser as its enrol form does, and hands on the cookie that nixie sets, which the proxy adds
// to the page. Any other answer of nixie's leaves the page to say what is wrong.
export async function answerPageCheck(request: Request, nixie: PreviewNixie): Promise<Response> {
  const cookie = request.headers.get('cookie');
  const cookies = cookie === null ? {} : { cookie };

  const current = await postSession(nixie, 'current', {}, cookies);

  if (current.status !== 401) {
    return new Response(null);
  }

  const enrolled = await postSession(nixie, 'enrol', {
    clientActionID: crypto.randomUUID(),
    code: await nixie.issueCode(),
    deviceName: 'Preview browser',
    tokenDelivery: 'cookie',
  });

  if (!enrolled.ok) {
    throw new Error(`nixie answered the enrolment with ${String(enrolled.status)}`);
  }

  const headers = new Headers();

  for (const cookieLine of enrolled.headers.getSetCookie()) {
    headers.append('set-cookie', cookieLine);
  }

  return new Response(null, { headers });
}

// Calls nixie's API by hand, because the image holds no packages.
function postSession(
  nixie: PreviewNixie,
  procedure: 'current' | 'enrol',
  input: Readonly<Record<string, string>>,
  headers: Readonly<Record<string, string>> = {},
): Promise<Response> {
  return fetch(`${nixie.url}/rpc/session/${procedure}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-nixie-client': 'preview', ...headers },
    body: JSON.stringify({ json: input }),
  });
}
