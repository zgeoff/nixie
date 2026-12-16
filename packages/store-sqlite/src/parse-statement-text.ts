// The token kinds and the state table of SQLite's own sqlite3_complete(), which decides where one
// statement ends. A trigger body holds semicolons, so only this state machine counts statements
// the way the engine does.
type Token = 'semicolon' | 'space' | 'other' | 'explain' | 'create' | 'temp' | 'trigger' | 'end';

const TOKEN_COLUMN: Readonly<Record<Token, number>> = {
  semicolon: 0,
  space: 1,
  other: 2,
  explain: 3,
  create: 4,
  temp: 5,
  trigger: 6,
  end: 7,
};

// Rows are states: 0 invalid, 1 start, 2 normal, 3 explain, 4 create, 5 trigger, 6 semicolon in a
// trigger, 7 end in a trigger. Columns follow TOKEN_COLUMN.
const TRANSITIONS: readonly (readonly number[])[] = [
  [1, 0, 2, 3, 4, 2, 2, 2],
  [1, 1, 2, 3, 4, 2, 2, 2],
  [1, 2, 2, 2, 2, 2, 2, 2],
  [1, 3, 3, 2, 4, 2, 2, 2],
  [1, 4, 2, 2, 2, 4, 5, 2],
  [6, 5, 5, 5, 5, 5, 5, 5],
  [6, 6, 5, 5, 5, 5, 5, 7],
  [1, 7, 5, 5, 5, 5, 5, 5],
];

export interface StatementText {
  // How many statements the text holds, counted as the engine counts them.
  readonly statementCount: number;

  // The first keyword of the text in upper case, or undefined when it starts with no word.
  readonly firstWord: string | undefined;
}

export function parseStatementText(text: string): StatementText {
  let state = 0;
  let statementCount = 0;
  let firstWord: string | undefined;
  let seenToken = false;

  for (const item of collectTokens(text)) {
    if (!seenToken && item.token !== 'space' && item.token !== 'semicolon') {
      seenToken = true;
      firstWord = item.word?.toUpperCase();
    }

    const next = TRANSITIONS[state]?.[TOKEN_COLUMN[item.token]] ?? 2;

    if (item.token === 'semicolon' && next === 1 && state !== 0 && state !== 1) {
      statementCount += 1;
    }

    state = next;
  }

  if (state !== 0 && state !== 1) {
    statementCount += 1;
  }

  return { statementCount, firstWord };
}

const KEYWORD_TOKENS: Readonly<Record<string, Token>> = {
  CREATE: 'create',
  EXPLAIN: 'explain',
  TEMP: 'temp',
  TEMPORARY: 'temp',
  TRIGGER: 'trigger',
  END: 'end',
};

function* collectTokens(text: string): Generator<{ token: Token; word?: string }> {
  let index = 0;

  while (index < text.length) {
    const character = text.charAt(index);

    if (character === ';') {
      index += 1;
      yield { token: 'semicolon' };
    } else if (/\s/u.test(character)) {
      index += 1;
      yield { token: 'space' };
    } else if (character === '/' && text.charAt(index + 1) === '*') {
      const close = text.indexOf('*/', index + 2);

      index = close === -1 ? text.length : close + 2;
      yield { token: 'space' };
    } else if (character === '-' && text.charAt(index + 1) === '-') {
      const newline = text.indexOf('\n', index + 2);

      index = newline === -1 ? text.length : newline + 1;
      yield { token: 'space' };
    } else if (character === '[') {
      const close = text.indexOf(']', index + 1);

      index = close === -1 ? text.length : close + 1;
      yield { token: 'other' };
    } else if (character === "'" || character === '"' || character === '`') {
      index = getQuoteEnd(text, index, character);
      yield { token: 'other' };
    } else if (isWordCharacter(character)) {
      const start = index;

      while (index < text.length && isWordCharacter(text.charAt(index))) {
        index += 1;
      }

      const word = text.slice(start, index);

      yield { token: KEYWORD_TOKENS[word.toUpperCase()] ?? 'other', word };
    } else {
      index += 1;
      yield { token: 'other' };
    }
  }
}

// A quote inside a quoted run is written twice, so a doubled quote does not end the run.
function getQuoteEnd(text: string, start: number, quote: string): number {
  let index = start + 1;

  while (index < text.length) {
    if (text.charAt(index) === quote) {
      if (text.charAt(index + 1) !== quote) {
        return index + 1;
      }

      index += 2;
    } else {
      index += 1;
    }
  }

  return text.length;
}

function isWordCharacter(character: string): boolean {
  return /[\w$]/u.test(character) || (character.codePointAt(0) ?? 0) > 0x7f;
}
