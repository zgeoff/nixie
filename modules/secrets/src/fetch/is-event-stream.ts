// Whether a reply is read as it arrives. A service may write the type in any letter case.
export function isEventStream(headers: Headers): boolean {
  return (headers.get('content-type') ?? '').toLowerCase().startsWith('text/event-stream');
}
