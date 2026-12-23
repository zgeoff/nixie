import type { ProxyHead, ProxyHeader } from './types.ts';

const REQUEST_LINE = /^(?<method>[A-Za-z]+) (?<target>[!-~]+) HTTP\/1\.[01]$/u;

// The head of a guest's request, or null for one that two servers could read in two ways.
export function parseProxyHead(text: string): ProxyHead | null {
  const [requestLine = '', ...lines] = text.split('\r\n');
  const request = REQUEST_LINE.exec(requestLine)?.groups;
  const headers = lines.map((line) => parseHeader(line));

  if (request === undefined || !headers.every((header) => header !== null)) {
    return null;
  }

  return { method: request['method'] ?? '', target: request['target'] ?? '', headers };
}

// A name, a colon, and a value with no control character but a tab. A line that goes on from the one
// before matches nothing, because servers read it in different ways.
const HEADER_LINE = /^(?<name>[\w!#$%&'*+.^`|~-]+):(?<value>[\t -~\u{80}-\u{FF}]*)$/u;

function parseHeader(line: string): ProxyHeader | null {
  const parts = HEADER_LINE.exec(line)?.groups;

  return parts === undefined
    ? null
    : { name: (parts['name'] ?? '').toLowerCase(), value: trimBlanks(parts['value'] ?? ''), line };
}

// HTTP allows only spaces and tabs around a value, and any other blank is part of it.
function trimBlanks(value: string): string {
  return value.replaceAll(/^[\t ]+|[\t ]+$/gu, '');
}
