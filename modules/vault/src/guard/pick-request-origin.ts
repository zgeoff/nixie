export function pickRequestOrigin(text: string): string {
  const lines = (text.split('\n\n')[0] ?? '').split('\n');
  const requestLine = lines[0] ?? '';

  const requestOrigin = /^[A-Z]+ /u.test(requestLine)
    ? URL.parse(requestLine.slice(requestLine.indexOf(' ') + 1).trim())?.origin
    : undefined;

  if (requestOrigin !== undefined && requestOrigin !== 'null') {
    return requestOrigin;
  }

  const hostLine = lines.find((line) => line.toLowerCase().startsWith('host:'));
  const headerHost = hostLine?.slice('host:'.length).trim();

  return headerHost === undefined ? '' : (URL.parse(`http://${headerHost}`)?.origin ?? '');
}
