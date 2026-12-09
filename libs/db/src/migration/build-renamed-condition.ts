type TokenKind = 'name' | 'string' | 'number' | 'space' | 'open' | 'close' | 'other';

interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

// A parenthesis that opens a macro call binds the name of its first argument for its body.
interface Frame {
  readonly binds: string | null;
}

// The CEL library stays in the policy module, so a migration renames a global variable with this
// scanner. It skips string literals, a field after a `.`, and a macro's bound variable in its body.
export function buildRenamedCondition(text: string, from: string, to: string): string {
  const tokens = collectTokens(text);
  const frames: Frame[] = [];
  let renamed = '';
  let previous: Token | null = null;

  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'open') {
      frames.push({ binds: findBoundName(tokens, index) });
    } else if (token.kind === 'close') {
      frames.pop();
    }

    const isGlobal =
      token.kind === 'name' &&
      token.text === from &&
      previous?.text !== '.' &&
      !frames.some((frame) => frame.binds === from);

    renamed += isGlobal ? to : token.text;

    if (token.kind !== 'space') {
      previous = token;
    }
  }

  return renamed;
}

function collectTokens(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;

  while (at < text.length) {
    const token = parseToken(text, at);

    tokens.push(token);

    at += token.text.length;
  }

  return tokens;
}

const namePattern = /^[A-Za-z_][A-Za-z0-9_]*/u;
const numberPattern = /^[0-9](?:[0-9A-Za-z_]|\.(?=[0-9]))*/u;
const spacePattern = /^(?:\s+|\/\/[^\n]*)+/u;
const stringPrefixPattern = /^(?:[rR][bB]?|[bB][rR]?)(?=["'])/u;

function parseToken(text: string, at: number): Token {
  const rest = text.slice(at);
  const space = spacePattern.exec(rest);

  if (space !== null) {
    return { kind: 'space', text: space[0] };
  }

  const prefix = stringPrefixPattern.exec(rest)?.[0] ?? '';
  const quote = rest[prefix.length];

  if (quote === '"' || quote === "'") {
    return { kind: 'string', text: parseString(rest, prefix) };
  }

  const name = namePattern.exec(rest);

  if (name !== null) {
    return { kind: 'name', text: name[0] };
  }

  const number = numberPattern.exec(rest);

  if (number !== null) {
    return { kind: 'number', text: number[0] };
  }

  const [character = ''] = rest;

  if (character === '(') {
    return { kind: 'open', text: character };
  }

  return { kind: character === ')' ? 'close' : 'other', text: character };
}

// A raw string reads a backslash as itself, and an unclosed string runs to the end of the text.
function parseString(rest: string, prefix: string): string {
  const isRaw = /[rR]/u.test(prefix);
  const quoteChar = rest[prefix.length] ?? '"';
  const triple = quoteChar.repeat(3);
  const isTriple = rest.startsWith(triple, prefix.length);
  const closing = isTriple ? triple : quoteChar;
  let at = prefix.length + closing.length;

  while (at < rest.length) {
    if (!isRaw && rest[at] === '\\') {
      at += 2;
    } else if (rest.startsWith(closing, at)) {
      return rest.slice(0, at + closing.length);
    } else {
      at += 1;
    }
  }

  return rest;
}

const bindingMacros: ReadonlySet<string> = new Set([
  'all',
  'exists',
  'exists_one',
  'map',
  'filter',
]);

// The first argument of a macro called as a method binds, such as `x` in `list.exists(x, x > 1)`.
function findBoundName(tokens: readonly Token[], openIndex: number): string | null {
  const macro = findNonSpace(tokens, openIndex, -1);
  const selector = macro === null ? null : findNonSpace(tokens, macro.index, -1);

  if (
    macro?.token.kind !== 'name' ||
    !bindingMacros.has(macro.token.text) ||
    selector?.token.text !== '.'
  ) {
    return null;
  }

  return findFirstArgumentName(tokens, openIndex);
}

function findNonSpace(
  tokens: readonly Token[],
  from: number,
  step: 1 | -1,
): { readonly token: Token; readonly index: number } | null {
  for (let index = from + step; index >= 0 && index < tokens.length; index += step) {
    const token = tokens[index];

    if (token !== undefined && token.kind !== 'space') {
      return { token, index };
    }
  }

  return null;
}

// The name that is the whole first argument, inside any number of parentheses, as in
// `list.exists((x), x > 1)`.
function findFirstArgumentName(tokens: readonly Token[], openIndex: number): string | null {
  let depth = 0;
  let variable = findNonSpace(tokens, openIndex, 1);

  while (variable?.token.kind === 'open') {
    depth += 1;
    variable = findNonSpace(tokens, variable.index, 1);
  }

  if (variable?.token.kind !== 'name') {
    return null;
  }

  let next = findNonSpace(tokens, variable.index, 1);

  for (let closed = 0; closed < depth; closed += 1) {
    if (next?.token.kind !== 'close') {
      return null;
    }

    next = findNonSpace(tokens, next.index, 1);
  }

  return next?.token.text === ',' ? variable.token.text : null;
}
