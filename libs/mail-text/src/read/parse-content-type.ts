import { decodeCharset } from '../decode/decode-charset.ts';

export interface ContentType {
  readonly type: string;
  readonly parameters: ReadonlyMap<string, string>;
}

// One numbered piece of a split parameter. Only an extended one is percent-encoded.
interface Piece {
  readonly raw: string;
  readonly isExtended: boolean;
}

const pieceNamePattern = /^(?<name>[^*]+)\*(?<index>\d+)(?<mark>\*?)$/u;

// Reads a Content-Type or Content-Disposition value into its type and its parameters. A quoted value
// keeps its semicolons. A plain parameter gives way to an extended one of its name, such as
// `filename*=UTF-8''caf%C3%A9.pdf`, or to numbered pieces, such as `filename*0="Autumn "`.
export function parseContentType(value: string | undefined): ContentType {
  const [type = '', ...rest] = splitParameters(value ?? '');

  const parameters = new Map<string, string>();
  const extended = new Map<string, string>();
  const split = new Map<string, Map<number, Piece>>();

  for (const part of rest) {
    const equals = part.indexOf('=');

    if (equals > 0) {
      const name = part.slice(0, equals).trim().toLowerCase();
      const raw = part.slice(equals + 1).trim();
      const numbered = pieceNamePattern.exec(name)?.groups;

      if (numbered !== undefined) {
        const whole = numbered['name'] ?? '';
        const pieces = split.get(whole) ?? new Map<number, Piece>();

        pieces.set(Number(numbered['index']), { raw, isExtended: numbered['mark'] === '*' });
        split.set(whole, pieces);
      } else if (name.endsWith('*')) {
        extended.set(name.slice(0, -1), decodeExtendedValue(raw));
      } else {
        parameters.set(name, unquote(raw));
      }
    }
  }

  for (const [name, pieces] of split) {
    if (pieces.has(0)) {
      parameters.set(name, joinPieces(pieces));
    }
  }

  for (const [name, decoded] of extended) {
    parameters.set(name, decoded);
  }

  return { type: type.trim().toLowerCase(), parameters };
}

function splitParameters(value: string): string[] {
  const parts: string[] = [];
  let current = '';
  let isQuoted = false;

  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);

    if (char === '\\' && isQuoted) {
      current += value.slice(index, index + 2);
      index += 1;
    } else if (char === '"') {
      isQuoted = !isQuoted;
      current += char;
    } else if (char === ';' && !isQuoted) {
      parts.push(current);

      current = '';
    } else {
      current += char;
    }
  }

  parts.push(current);

  return parts;
}

const extendedValuePattern = /^(?<charset>[^']*)'[^']*'(?<encoded>.*)$/u;

function decodeExtendedValue(raw: string): string {
  const groups = extendedValuePattern.exec(raw)?.groups;

  if (groups === undefined) {
    return unquote(raw);
  }

  const bytes = Buffer.from(decodePercents(groups['encoded'] ?? ''), 'latin1');

  return decodeCharset(bytes, groups['charset'] ?? '');
}

const quotedValuePattern = /^"(?<inner>(?:[^"\\]|\\.)*)"$/u;

function unquote(raw: string): string {
  const inner = quotedValuePattern.exec(raw)?.groups?.['inner'];

  return inner === undefined ? raw : inner.replaceAll(/\\(?<escaped>.)/gu, '$<escaped>');
}

// The bytes of a percent-encoded text, one character each.
function decodePercents(encoded: string): string {
  return encoded.replaceAll(/%(?<hex>[0-9A-Fa-f]{2})/gu, (_match, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  );
}

// Joins the pieces from 0 up to the first one that is missing. The first piece names the charset, and
// a letter can start in one piece and end in the next, so the bytes are joined before they are read.
function joinPieces(pieces: ReadonlyMap<number, Piece>): string {
  let charset: string | null = null;
  let joined = '';

  for (let index = 0; ; index += 1) {
    const piece = pieces.get(index);

    if (piece === undefined) {
      break;
    }

    if (piece.isExtended) {
      const groups = index === 0 ? extendedValuePattern.exec(piece.raw)?.groups : undefined;

      charset ??= groups?.['charset'] ?? '';
      joined += decodePercents(groups?.['encoded'] ?? piece.raw);
    } else {
      joined += unquote(piece.raw);
    }
  }

  return charset === null ? joined : decodeCharset(Buffer.from(joined, 'latin1'), charset);
}
