const READ_START = /^\s*(?:select|with|values)\b/iu;

const WRITE_WORD =
  /\b(?:insert|update|delete|replace|create|drop|alter|pragma|attach|detach|vacuum|reindex|analyze|savepoint|release|begin|commit|rollback)\b/iu;

// One statement that only reads. A CTE can end in a write, and a second statement could do
// anything, so either refuses.
export function isReadStatement(text: string): boolean {
  const statement = text.trim().replace(/;\s*$/u, '');

  if (!READ_START.test(statement) || statement.includes(';')) {
    return false;
  }

  return !/^\s*with\b/iu.test(statement) || !WRITE_WORD.test(statement);
}
