import type {
  KyselyPlugin,
  OperationNode,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from 'kysely';
import {
  AliasNode,
  DeleteQueryNode,
  IdentifierNode,
  InsertQueryNode,
  MergeQueryNode,
  RawNode,
  SelectQueryNode,
  TableNode,
  UpdateQueryNode,
} from 'kysely';

export interface WrittenTables {
  readonly names: Set<string>;

  // false once a statement wrote a table that its query does not name, such as raw SQL
  isComplete: boolean;
}

// Notes each table a statement of the transaction writes, so the commit can tell its subscribers
// what it changed. A statement whose target it cannot name marks the set incomplete. A precompiled
// query passed to executeQuery skips every plugin, so its write goes unseen.
export function buildWrittenTablesPlugin(written: WrittenTables): KyselyPlugin {
  return {
    transformQuery: (args: PluginTransformQueryArgs): RootOperationNode => {
      const target = pickWriteTarget(args.node);

      if (target.kind === 'table') {
        written.names.add(target.name);
      }

      if (target.kind === 'unknown') {
        written.isComplete = false;
      }

      return args.node;
    },
    transformResult: (args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> =>
      Promise.resolve(args.result),
  };
}

type WriteTarget =
  | { readonly kind: 'read' }
  | { readonly kind: 'table'; readonly name: string }
  | { readonly kind: 'unknown' };

const unknownTarget: WriteTarget = { kind: 'unknown' };

// SQLite allows only a select inside a common table expression, so a query's own target is the one
// table it can write.
function pickWriteTarget(node: RootOperationNode): WriteTarget {
  if (SelectQueryNode.is(node)) {
    return { kind: 'read' };
  }

  if (InsertQueryNode.is(node) || MergeQueryNode.is(node)) {
    return toTarget(node.into);
  }

  if (UpdateQueryNode.is(node)) {
    return toTarget(node.table);
  }

  if (DeleteQueryNode.is(node)) {
    return node.from.froms.length === 1 ? toTarget(node.from.froms[0]) : unknownTarget;
  }

  if (RawNode.is(node)) {
    return pickRawTarget(node);
  }

  return unknownTarget;
}

function toTarget(node: OperationNode | undefined): WriteTarget {
  const table = node !== undefined && AliasNode.is(node) ? node.node : node;

  if (table === undefined) {
    return unknownTarget;
  }

  if (TableNode.is(table)) {
    const schema = table.table.schema?.name;

    return toTableTarget([...(schema === undefined ? [] : [schema]), table.table.identifier.name]);
  }

  // sql.table wraps its table in a raw node, and sql.id its names, as `schema.table` with a schema
  if (!RawNode.is(table)) {
    return unknownTarget;
  }

  const [only] = table.parameters;

  if (table.parameters.length === 1 && only !== undefined && TableNode.is(only)) {
    return toTarget(only);
  }

  const names = table.parameters;

  return names.length > 0 && names.every((name) => IdentifierNode.is(name))
    ? toTableTarget(names.map((name) => name.name))
    : unknownTarget;
}

// SQLite matches names without case, and the main database's tables need no schema, so `MAIN.Notes`
// and `notes` name one table.
function toTableTarget(parts: readonly string[]): WriteTarget {
  const lowered = parts.map((part) => part.toLowerCase());
  const named = lowered.length > 1 && lowered[0] === 'main' ? lowered.slice(1) : lowered;

  return { kind: 'table', name: named.join('.') };
}

const rawWriteVerb =
  /^\s*(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+/iu;

const rawTableName =
  /^(?:(?:"(?<quotedSchema>[^"]+)"|(?<schema>\w+))\.)?(?:"(?<quotedTable>[^"]+)"|(?<table>\w+))/u;

// A raw statement names its target in its text, or as its first parameter, such as a table that
// sql.table passes in.
function pickRawTarget(node: RawNode): WriteTarget {
  const [head = ''] = node.sqlFragments;

  if (/^\s*select\b/iu.test(head)) {
    return { kind: 'read' };
  }

  const verb = rawWriteVerb.exec(head);

  if (verb === null) {
    return unknownTarget;
  }

  const rest = head.slice(verb[0].length);

  if (rest.length === 0) {
    return toTarget(node.parameters[0]);
  }

  const name = rawTableName.exec(rest);
  const schema = name?.groups?.['quotedSchema'] ?? name?.groups?.['schema'];
  const table = name?.groups?.['quotedTable'] ?? name?.groups?.['table'];

  // a name that goes on past what the pattern read, such as `main . "notes"`, is one it can't name
  if (
    name === null ||
    table === undefined ||
    rest.slice(name[0].length).trimStart().startsWith('.')
  ) {
    return unknownTarget;
  }

  return toTableTarget([...(schema === undefined ? [] : [schema]), table]);
}
