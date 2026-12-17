import type { StatementText } from './parse-statement-text.ts';

// Transaction control goes only through transaction() and savepoint(), so a raw statement can
// never commit, roll back or release a scope the store is tracking.
const TRANSACTION_CONTROL = new Set(['BEGIN', 'COMMIT', 'END', 'ROLLBACK', 'SAVEPOINT', 'RELEASE']);

export interface StatementCall {
  readonly isLedgerWrite: boolean;
}

// Returns why the store refuses the statement, or undefined when it may run. A ledger call is the
// migration runner's own write, the one caller that may write the storage_ tables.
export function pickStatementRefusal(
  statement: StatementText,
  call: StatementCall,
): string | undefined {
  const [first, second] = statement.leading;

  if (statement.statementCount > 1) {
    return 'a call runs exactly one statement';
  }

  if (first !== undefined && TRANSACTION_CONTROL.has(first)) {
    return 'transaction control goes through transaction and savepoint';
  }

  if (first === 'ATTACH' || first === 'DETACH') {
    return 'a call cannot attach or detach a database';
  }

  if (first === 'CREATE' && isTemporary(second, statement.qualifiers)) {
    return 'a call cannot create a temporary object';
  }

  if (first === 'CREATE' && second === 'VIRTUAL') {
    return 'a call cannot create a virtual table, whose index may keep erased content';
  }

  if (first === 'PRAGMA' && !isReadPragma(statement.leading)) {
    return 'a call may only read a pragma';
  }

  if (!call.isLedgerWrite && isStorageWrite(statement.names)) {
    return 'only the migration runner writes the storage_ tables';
  }

  return undefined;
}

// CREATE TEMP ..., or a name in the temp schema, such as CREATE TABLE temp.notes.
function isTemporary(second: string | undefined, qualifiers: readonly string[]): boolean {
  return [second, ...qualifiers].some((word) => word === 'TEMP' || word === 'TEMPORARY');
}

// Pragmas that only read. Any other pragma, and any pragma given a value, can change the
// connection in a way a rollback does not undo, such as turning secure_delete off.
const READ_PRAGMAS = new Set([
  'APPLICATION_ID',
  'COLLATION_LIST',
  'COMPILE_OPTIONS',
  'DATA_VERSION',
  'DATABASE_LIST',
  'ENCODING',
  'FOREIGN_KEY_CHECK',
  'FOREIGN_KEY_LIST',
  'FOREIGN_KEYS',
  'FREELIST_COUNT',
  'FUNCTION_LIST',
  'INDEX_INFO',
  'INDEX_LIST',
  'INDEX_XINFO',
  'INTEGRITY_CHECK',
  'JOURNAL_MODE',
  'MODULE_LIST',
  'PAGE_COUNT',
  'PAGE_SIZE',
  'PRAGMA_LIST',
  'QUICK_CHECK',
  'SCHEMA_VERSION',
  'SECURE_DELETE',
  'SYNCHRONOUS',
  'TABLE_INFO',
  'TABLE_LIST',
  'TABLE_XINFO',
  'USER_VERSION',
]);

// The read pragmas that take a table or index name in parentheses.
const ARGUMENT_PRAGMAS = new Set([
  'FOREIGN_KEY_CHECK',
  'FOREIGN_KEY_LIST',
  'INDEX_INFO',
  'INDEX_LIST',
  'INDEX_XINFO',
  'INTEGRITY_CHECK',
  'QUICK_CHECK',
  'TABLE_INFO',
  'TABLE_LIST',
  'TABLE_XINFO',
]);

// PRAGMA name, PRAGMA schema.name, and either form followed by `(argument)`.
function isReadPragma(leading: readonly string[]): boolean {
  const hasSchema = leading[2] === '.';
  const name = hasSchema ? leading[3] : leading[1];
  const after = hasSchema ? leading[4] : leading[2];

  if (name === undefined || !READ_PRAGMAS.has(name)) {
    return false;
  }

  if (after === undefined) {
    return true;
  }

  return after === '(' && ARGUMENT_PRAGMAS.has(name);
}

const WRITE_WORDS = new Set(['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'DROP', 'ALTER', 'CREATE']);

function isStorageWrite(names: readonly string[]): boolean {
  return (
    names.some((name) => name.startsWith('STORAGE_')) && names.some((name) => WRITE_WORDS.has(name))
  );
}
