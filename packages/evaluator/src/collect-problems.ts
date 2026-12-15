import type {
  CallExpression,
  Expression,
  Identifier,
  MemberExpression,
  ModuleDeclaration,
  Node,
  PrivateIdentifier,
  Program,
  SpreadElement,
  Statement,
  Super,
} from 'acorn';
import { match } from 'ts-pattern';
import {
  ALLOWED_BINARY,
  ALLOWED_UNARY,
  FORBIDDEN_KEYS,
  MAX_DEPTH,
  MAX_NODES,
  RESERVED_NAMES,
} from './constants.ts';

interface CheckState {
  problems: string[];
  nodes: number;
  scopes: Set<string>[];
}

// Checks a whole program against the allowlist before any of it runs. Returns every problem found,
// each naming the line and the unsupported syntax, so a model can rewrite the program.
export function collectProblems(program: Program): string[] {
  const state: CheckState = { problems: [], nodes: 0, scopes: [new Set()] };

  for (const statement of program.body) {
    checkStatement(statement, state, 1);
  }

  return state.problems;
}

// The syntax a program may use, in a form a tool description can quote.
export const SUPPORTED_SYNTAX =
  'Supported: const/let, if/else, return, await api calls, literals, object and array literals, ' +
  'property and index reads, .length, ===, !==, <, >, +, -, *, /, %, &&, ||, ??, !, and ?:.';

function checkStatement(
  node: Statement | ModuleDeclaration,
  state: CheckState,
  depth: number,
): void {
  if (!canEnter(node, state, depth)) {
    return;
  }

  match(node)
    .with({ type: 'ExpressionStatement' }, (statement) => {
      checkExpression(statement.expression, state, depth + 1);
    })
    .with({ type: 'VariableDeclaration' }, (declaration) => {
      if (declaration.kind !== 'const' && declaration.kind !== 'let') {
        report(state, declaration, `use const or let, not ${declaration.kind}`);

        return;
      }

      for (const declarator of declaration.declarations) {
        if (!canEnter(declarator, state, depth + 1)) {
          return;
        }

        if (declarator.init) {
          checkExpression(declarator.init, state, depth + 1);
        }

        if (declarator.id.type !== 'Identifier') {
          report(
            state,
            declarator.id,
            'destructuring is not supported; read each property instead',
          );

          continue;
        }

        declareName(declarator.id, state);
      }
    })
    .with({ type: 'IfStatement' }, (statement) => {
      checkExpression(statement.test, state, depth + 1);
      checkBlockLike(statement.consequent, state, depth + 1);

      if (statement.alternate) {
        checkBlockLike(statement.alternate, state, depth + 1);
      }
    })
    .with({ type: 'BlockStatement' }, (block) => {
      checkBlockLike(block, state, depth);
    })
    .with({ type: 'ReturnStatement' }, (statement) => {
      if (statement.argument) {
        checkExpression(statement.argument, state, depth + 1);
      }
    })
    .with({ type: 'EmptyStatement' }, () => {})
    .otherwise((other) => {
      report(state, other, `${describeNode(other.type)} is not supported. ${SUPPORTED_SYNTAX}`);
    });
}

function canEnter(node: Node, state: CheckState, depth: number): boolean {
  state.nodes += 1;

  if (state.nodes === MAX_NODES + 1) {
    report(state, node, `program has more than ${MAX_NODES} syntax nodes`);
  }

  if (depth > MAX_DEPTH) {
    report(state, node, `program nests deeper than ${MAX_DEPTH} levels`);

    return false;
  }

  return state.nodes <= MAX_NODES;
}

function report(state: CheckState, node: Node, message: string): void {
  state.problems.push(`at offset ${node.start}: ${message}`);
}

function checkExpression(
  node: Expression | SpreadElement | PrivateIdentifier | Super,
  state: CheckState,
  depth: number,
): void {
  if (!canEnter(node, state, depth)) {
    return;
  }

  match(node)
    .with({ type: 'Literal' }, (literal) => {
      if (literal.regex || literal.bigint !== undefined) {
        report(state, literal, 'regular expression and bigint literals are not supported');
      }
    })
    .with({ type: 'TemplateLiteral' }, (template) => {
      for (const expression of template.expressions) {
        checkExpression(expression, state, depth + 1);
      }
    })
    .with({ type: 'Identifier' }, (id) => {
      if (id.name === 'api') {
        report(
          state,
          id,
          'use api only as await api.describe("feature") or await api.feature.operation(input)',
        );
      } else if (id.name !== 'undefined' && !state.scopes.some((scope) => scope.has(id.name))) {
        report(
          state,
          id,
          `${id.name} is not defined; only names the program declares are available`,
        );
      }
    })
    .with({ type: 'ObjectExpression' }, (object) => {
      for (const property of object.properties) {
        if (property.type === 'SpreadElement') {
          report(state, property, 'object spread is not supported; list each property');
          continue;
        }

        if (property.kind !== 'init' || property.method || property.computed) {
          report(
            state,
            property,
            'only plain key: value properties are supported in object literals',
          );

          continue;
        }

        const key = pickStaticKey(property.key);

        if (key === undefined || FORBIDDEN_KEYS.has(key)) {
          report(
            state,
            property.key,
            'property names must be plain names, and not __proto__, constructor or prototype',
          );

          continue;
        }

        checkExpression(property.value, state, depth + 1);
      }
    })
    .with({ type: 'ArrayExpression' }, (array) => {
      for (const element of array.elements) {
        if (element === null || element.type === 'SpreadElement') {
          report(state, array, 'array holes and spread are not supported');
          continue;
        }

        checkExpression(element, state, depth + 1);
      }
    })
    .with({ type: 'MemberExpression' }, (member) => {
      checkMember(member, state, depth);
    })
    .with({ type: 'ChainExpression' }, (chain) => {
      if (chain.expression.type === 'CallExpression') {
        report(state, chain, 'optional calls are not supported');

        return;
      }

      checkMember(chain.expression, state, depth + 1);
    })
    .with({ type: 'AwaitExpression' }, (awaited) => {
      if (awaited.argument.type === 'CallExpression') {
        checkAPICall(awaited.argument, state, depth + 1);
      } else {
        checkExpression(awaited.argument, state, depth + 1);
      }
    })
    .with({ type: 'CallExpression' }, (call) => {
      const message = isAPICallShape(call)
        ? 'put await directly before each api call'
        : `only api calls are supported; array methods, functions and other calls are not available. ${SUPPORTED_SYNTAX}`;

      report(state, call, message);
    })
    .with({ type: 'BinaryExpression' }, (binary) => {
      if (!ALLOWED_BINARY.has(binary.operator)) {
        report(
          state,
          binary,
          `operator ${binary.operator} is not supported${binary.operator === '==' || binary.operator === '!=' ? '; use === or !==' : ''}`,
        );
      }

      checkExpression(binary.left, state, depth + 1);
      checkExpression(binary.right, state, depth + 1);
    })
    .with({ type: 'LogicalExpression' }, (logical) => {
      checkExpression(logical.left, state, depth + 1);
      checkExpression(logical.right, state, depth + 1);
    })
    .with({ type: 'UnaryExpression' }, (unary) => {
      if (!ALLOWED_UNARY.has(unary.operator)) {
        report(state, unary, `operator ${unary.operator} is not supported`);
      }

      checkExpression(unary.argument, state, depth + 1);
    })
    .with({ type: 'ConditionalExpression' }, (conditional) => {
      checkExpression(conditional.test, state, depth + 1);
      checkExpression(conditional.consequent, state, depth + 1);
      checkExpression(conditional.alternate, state, depth + 1);
    })
    .with({ type: 'ParenthesizedExpression' }, (parenthesized) => {
      checkExpression(parenthesized.expression, state, depth + 1);
    })
    .otherwise((other) => {
      report(state, other, `${describeNode(other.type)} is not supported. ${SUPPORTED_SYNTAX}`);
    });
}

function checkMember(member: MemberExpression, state: CheckState, depth: number): void {
  if (readAPIRoot(member)) {
    report(
      state,
      member,
      'use api only as await api.describe("feature") or await api.feature.operation(input)',
    );

    return;
  }

  if (member.object.type === 'Super') {
    report(state, member, 'super is not supported');

    return;
  }

  checkExpression(member.object, state, depth + 1);

  if (member.computed) {
    checkExpression(member.property, state, depth + 1);

    return;
  }

  if (member.property.type !== 'Identifier' || FORBIDDEN_KEYS.has(member.property.name)) {
    report(
      state,
      member.property,
      'reading __proto__, constructor, prototype or private names is not supported',
    );
  }
}

function readAPIRoot(member: MemberExpression): boolean {
  let object = member.object;

  while (object.type === 'MemberExpression') {
    object = object.object;
  }

  return object.type === 'Identifier' && object.name === 'api';
}

function checkAPICall(call: CallExpression, state: CheckState, depth: number): void {
  if (!canEnter(call, state, depth)) {
    return;
  }

  if (!isAPICallShape(call)) {
    report(
      state,
      call,
      `only api calls are supported; array methods, functions and other calls are not available. ${
        SUPPORTED_SYNTAX
      }`,
    );

    return;
  }

  if (call.arguments.length !== 1) {
    report(
      state,
      call,
      'each api call takes exactly one argument: a feature name for describe, an input object for an operation',
    );
  }

  for (const argument of call.arguments) {
    if (argument.type === 'SpreadElement') {
      report(state, argument, 'spread arguments are not supported');
      continue;
    }

    checkExpression(argument, state, depth + 1);
  }
}

// api.describe(...) or api.<feature>.<operation>(...), every part a plain, allowed name.
function isAPICallShape(call: CallExpression): boolean {
  if (call.optional || call.callee.type !== 'MemberExpression') {
    return false;
  }

  return pickAPIPath(call.callee) !== undefined;
}

export function pickAPIPath(callee: MemberExpression): string | undefined {
  const last = pickPlainName(callee);

  if (last === undefined) {
    return undefined;
  }

  const object = callee.object;

  if (object.type === 'Identifier') {
    return object.name === 'api' && last === 'describe' ? 'describe' : undefined;
  }

  if (
    object.type !== 'MemberExpression' ||
    object.object.type !== 'Identifier' ||
    object.object.name !== 'api'
  ) {
    return undefined;
  }

  const feature = pickPlainName(object);

  if (feature === undefined || feature === 'describe') {
    return undefined;
  }

  return `${feature}.${last}`;
}

function pickPlainName(member: MemberExpression): string | undefined {
  if (member.computed || member.optional || member.property.type !== 'Identifier') {
    return undefined;
  }

  return FORBIDDEN_KEYS.has(member.property.name) ? undefined : member.property.name;
}

export function pickStaticKey(key: Expression | PrivateIdentifier): string | undefined {
  if (key.type === 'Identifier') {
    return key.name;
  }

  if (key.type === 'Literal' && typeof key.value === 'string') {
    return key.value;
  }

  return undefined;
}

function describeNode(type: string): string {
  const names: Record<string, string> = {
    ArrowFunctionExpression: 'an arrow function',
    FunctionExpression: 'a function',
    FunctionDeclaration: 'a function',
    ForStatement: 'a for loop',
    ForOfStatement: 'a for...of loop',
    ForInStatement: 'a for...in loop',
    WhileStatement: 'a while loop',
    DoWhileStatement: 'a do...while loop',
    TryStatement: 'try/catch',
    ThrowStatement: 'throw',
    AssignmentExpression: 'assignment',
    UpdateExpression: '++ or --',
    ThisExpression: 'this',
    NewExpression: 'new',
    ImportExpression: 'dynamic import',
    ClassDeclaration: 'a class',
    ClassExpression: 'a class',
    TaggedTemplateExpression: 'a tagged template',
    SequenceExpression: 'the comma operator',
    YieldExpression: 'yield',
    MetaProperty: 'new.target or import.meta',
  };

  return names[type] ?? type;
}

function declareName(id: Identifier, state: CheckState): void {
  if (RESERVED_NAMES.has(id.name)) {
    report(state, id, `the name ${id.name} is reserved`);

    return;
  }

  if (state.scopes.some((scope) => scope.has(id.name))) {
    report(state, id, `${id.name} is already declared; pick a new name`);

    return;
  }

  state.scopes.at(-1)?.add(id.name);
}

function checkBlockLike(node: Statement, state: CheckState, depth: number): void {
  state.scopes.push(new Set());

  if (node.type === 'BlockStatement') {
    for (const statement of node.body) {
      checkStatement(statement, state, depth + 1);
    }
  } else {
    checkStatement(node, state, depth);
  }

  state.scopes.pop();
}
