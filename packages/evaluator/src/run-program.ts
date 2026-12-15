import type {
  Expression,
  MemberExpression,
  ModuleDeclaration,
  PrivateIdentifier,
  Program,
  SpreadElement,
  Statement,
  Super,
} from 'acorn';
import { match } from 'ts-pattern';
import { pickAPIPath, pickStaticKey } from './collect-problems.ts';
import { FORBIDDEN_KEYS, MAX_STRING_LENGTH } from './constants.ts';
import { ProgramError } from './program-error.ts';
import { createDataObject } from './to-data.ts';
import type { Data } from './to-data.ts';

// The interpreter's only way out: one call per api use, through the bridge. It never calls a
// function it read from program data and never reads a property it did not put there.
export interface ProgramRuntime {
  callAPI: (path: string, input: Data) => Promise<Data>;
}

// Runs a program that has already passed the allowlist check.
export async function runProgram(program: Program, runtime: ProgramRuntime): Promise<Data> {
  const outcome = await runStatements(program.body, createScope(undefined), runtime);

  return outcome?.value;
}

interface Scope {
  names: Map<string, Data>;
  parent: Scope | undefined;
}

interface Returned {
  value: Data;
}

async function runStatements(
  statements: readonly (Statement | ModuleDeclaration)[],
  scope: Scope,
  runtime: ProgramRuntime,
): Promise<Returned | null> {
  for (const statement of statements) {
    const outcome = await runStatement(statement, scope, runtime);

    if (outcome !== null) {
      return outcome;
    }
  }

  return null;
}

function runStatement(
  node: Statement | ModuleDeclaration,
  scope: Scope,
  runtime: ProgramRuntime,
): Promise<Returned | null> {
  return Promise.resolve(
    match(node)
      .with({ type: 'ExpressionStatement' }, async (statement) => {
        await runExpression(statement.expression, scope, runtime);

        return null;
      })
      .with({ type: 'VariableDeclaration' }, async (declaration) => {
        for (const declarator of declaration.declarations) {
          const value = declarator.init
            ? await runExpression(declarator.init, scope, runtime)
            : undefined;

          if (declarator.id.type === 'Identifier') {
            scope.names.set(declarator.id.name, value);
          }
        }

        return null;
      })
      .with({ type: 'IfStatement' }, async (statement) => {
        const test = await runExpression(statement.test, scope, runtime);

        const isSelected = Boolean(test);
        const branch = isSelected ? statement.consequent : statement.alternate;

        if (!branch) {
          return null;
        }

        return runStatement(branch, createScope(scope), runtime);
      })
      .with({ type: 'BlockStatement' }, (block) =>
        runStatements(block.body, createScope(scope), runtime),
      )
      .with({ type: 'ReturnStatement' }, async (statement) => ({
        value: statement.argument
          ? await runExpression(statement.argument, scope, runtime)
          : undefined,
      }))
      .with({ type: 'EmptyStatement' }, () => null)
      .otherwise((other) => {
        throw new ProgramError('refused', `unchecked syntax ${other.type}`);
      }),
  );
}

function runExpression(
  node: Expression | SpreadElement | PrivateIdentifier | Super,
  scope: Scope,
  runtime: ProgramRuntime,
): Promise<Data> {
  return Promise.resolve(
    match(node)
      .with({ type: 'Literal' }, (literal) => {
        const value = literal.value;

        if (value === undefined || typeof value === 'object' || typeof value === 'bigint') {
          return value === null ? null : refuse(literal.type);
        }

        return value;
      })
      .with({ type: 'TemplateLiteral' }, async (template) => {
        let text = '';

        for (const [index, quasi] of template.quasis.entries()) {
          text += quasi.value.cooked ?? '';

          const expression = template.expressions[index];

          if (expression) {
            const part = await runExpression(expression, scope, runtime);

            text += formatPrimitive(part);
          }

          checkString(text);
        }

        return text;
      })
      .with({ type: 'Identifier' }, (id) =>
        id.name === 'undefined' ? undefined : readName(scope, id.name),
      )
      .with({ type: 'ObjectExpression' }, async (object) => {
        const result = createDataObject(null);

        for (const property of object.properties) {
          if (property.type !== 'Property') {
            return refuse(property.type);
          }

          const key = pickStaticKey(property.key);

          if (key === undefined || FORBIDDEN_KEYS.has(key)) {
            return refuse('property key');
          }

          result[key] = await runExpression(property.value, scope, runtime);
        }

        return result;
      })
      .with({ type: 'ArrayExpression' }, async (array) => {
        const result: Data[] = [];

        for (const element of array.elements) {
          if (element === null || element.type === 'SpreadElement') {
            return refuse('array hole');
          }

          const item = await runExpression(element, scope, runtime);

          result.push(item);
        }

        return result;
      })
      .with({ type: 'MemberExpression' }, async (member) => {
        const read = await runMember(member, scope, runtime);

        return read.value;
      })
      .with({ type: 'ChainExpression' }, async (chain) => {
        if (chain.expression.type !== 'MemberExpression') {
          return refuse(chain.expression.type);
        }

        const read = await runMember(chain.expression, scope, runtime);

        return read.value;
      })
      .with({ type: 'AwaitExpression' }, async (awaited) => {
        if (awaited.argument.type !== 'CallExpression') {
          return runExpression(awaited.argument, scope, runtime);
        }

        const call = awaited.argument;

        if (call.callee.type !== 'MemberExpression') {
          return refuse(call.callee.type);
        }

        const path = pickAPIPath(call.callee);

        if (path === undefined) {
          return refuse('call');
        }

        const [argument] = call.arguments;

        if (argument === undefined || argument.type === 'SpreadElement') {
          return refuse('api call argument');
        }

        const input = await runExpression(argument, scope, runtime);

        if (path === 'describe' && typeof input !== 'string') {
          throw new ProgramError('fault', 'api.describe takes a feature name as a string');
        }

        return runtime.callAPI(path, input);
      })
      .with({ type: 'BinaryExpression' }, async (binary) => {
        if (binary.left.type === 'PrivateIdentifier') {
          return refuse(binary.left.type);
        }

        const left = await runExpression(binary.left, scope, runtime);
        const right = await runExpression(binary.right, scope, runtime);

        return applyBinary(binary.operator, left, right);
      })
      .with({ type: 'LogicalExpression' }, async (logical) => {
        const left = await runExpression(logical.left, scope, runtime);

        const isLeftTruthy = Boolean(left);

        return match(logical.operator)
          .with('&&', () => (isLeftTruthy ? runExpression(logical.right, scope, runtime) : left))
          .with('||', () => (isLeftTruthy ? left : runExpression(logical.right, scope, runtime)))
          .with('??', () => left ?? runExpression(logical.right, scope, runtime))
          .exhaustive();
      })
      .with({ type: 'UnaryExpression' }, async (unary) => {
        const value = await runExpression(unary.argument, scope, runtime);

        const isValueTruthy = Boolean(value);

        return match(unary.operator)
          .with('!', () => !isValueTruthy)
          .with('-', () => -toNumber(value, '-'))
          .with('+', () => toNumber(value, '+'))
          .with('typeof', () => (Array.isArray(value) || value === null ? 'object' : typeof value))
          .otherwise((operator) => refuse(operator));
      })
      .with({ type: 'ConditionalExpression' }, async (conditional) => {
        const test = await runExpression(conditional.test, scope, runtime);

        const isSelected = Boolean(test);

        return isSelected
          ? runExpression(conditional.consequent, scope, runtime)
          : runExpression(conditional.alternate, scope, runtime);
      })
      .with({ type: 'ParenthesizedExpression' }, (parenthesized) =>
        runExpression(parenthesized.expression, scope, runtime),
      )
      .otherwise((other) => refuse(other.type)),
  );
}

function refuse(what: string): never {
  throw new ProgramError('refused', `unchecked syntax ${what}`);
}

function formatPrimitive(value: Data): string {
  if (value !== null && typeof value === 'object') {
    throw new ProgramError(
      'fault',
      `cannot turn ${describeValue(value)} into text; read a property first`,
    );
  }

  return String(value);
}

function describeValue(value: Data): string {
  if (Array.isArray(value)) {
    return 'an array';
  }

  if (value === null) {
    return 'null';
  }

  return typeof value === 'object' ? 'an object' : typeof value;
}

function checkString(text: string): string {
  if (text.length > MAX_STRING_LENGTH) {
    throw new ProgramError('limit', `a string grew past ${MAX_STRING_LENGTH} characters`);
  }

  return text;
}

function readName(scope: Scope, name: string): Data {
  for (let current: Scope | undefined = scope; current; current = current.parent) {
    if (current.names.has(name)) {
      return current.names.get(name);
    }
  }

  throw new ProgramError('fault', `${name} is not defined`);
}

interface Read {
  value: Data;
  short: boolean;
}

// Returns short: true when an optional link found null or undefined, which ends the whole chain.
async function runMember(
  member: MemberExpression,
  scope: Scope,
  runtime: ProgramRuntime,
): Promise<Read> {
  if (member.object.type === 'Super') {
    return refuse('super');
  }

  const target =
    member.object.type === 'MemberExpression'
      ? await runMember(member.object, scope, runtime)
      : { value: await runExpression(member.object, scope, runtime), short: false };

  if (target.short) {
    return target;
  }

  if (target.value === null || target.value === undefined) {
    if (member.optional) {
      return { value: undefined, short: true };
    }

    const name = member.computed
      ? 'an index'
      : `'${member.property.type === 'Identifier' ? member.property.name : '?'}'`;

    throw new ProgramError('fault', `cannot read ${name} of ${String(target.value)}`);
  }

  let key: Data;

  if (member.computed) {
    key = await runExpression(member.property, scope, runtime);
  } else if (member.property.type === 'Identifier') {
    key = member.property.name;
  } else {
    return refuse(member.property.type);
  }

  return { value: readProperty(target.value, key), short: false };
}

// Reads only array elements, .length, and the own keys of program data.
export function readProperty(target: Data, key: Data): Data {
  if (typeof key !== 'string' && typeof key !== 'number') {
    throw new ProgramError('fault', 'a property key must be a string or a number');
  }

  if (typeof target === 'string' || Array.isArray(target)) {
    if (key === 'length') {
      return target.length;
    }

    const index = parseIndex(key);

    if (!Number.isInteger(index) || index < 0 || index >= target.length) {
      return undefined;
    }

    if (Array.isArray(target) && !Object.hasOwn(target, index)) {
      return undefined;
    }

    return target[index];
  }

  if (target === null || typeof target !== 'object') {
    return undefined;
  }

  const name = String(key);

  if (FORBIDDEN_KEYS.has(name) || !Object.hasOwn(target, name)) {
    return undefined;
  }

  return target[name];
}

function parseIndex(key: string | number): number {
  if (typeof key === 'number') {
    return key;
  }

  return /^(?:0|[1-9]\d*)$/u.test(key) ? Number(key) : Number.NaN;
}

// Operators work only on primitives, so no host conversion method (toString, valueOf) ever runs.
function applyBinary(operator: string, left: Data, right: Data): Data {
  if (operator === '===') {
    return left === right;
  }

  if (operator === '!==') {
    return left !== right;
  }

  if (operator === '+' && (typeof left === 'string' || typeof right === 'string')) {
    return checkString(formatPrimitive(left) + formatPrimitive(right));
  }

  if (
    ['<', '<=', '>', '>='].includes(operator) &&
    typeof left === 'string' &&
    typeof right === 'string'
  ) {
    return isOrdered(operator, left, right);
  }

  const leftNumber = toNumber(left, operator);
  const rightNumber = toNumber(right, operator);

  return match(operator)
    .with('<', '<=', '>', '>=', (comparison) => isOrdered(comparison, leftNumber, rightNumber))
    .with('+', () => leftNumber + rightNumber)
    .with('-', () => leftNumber - rightNumber)
    .with('*', () => leftNumber * rightNumber)
    .with('/', () => leftNumber / rightNumber)
    .with('%', () => leftNumber % rightNumber)
    .otherwise(() => refuse(operator));
}

function isOrdered<T extends string | number>(operator: string, first: T, second: T): boolean {
  return match(operator)
    .with('<', () => first < second)
    .with('<=', () => first <= second)
    .with('>', () => first > second)
    .otherwise(() => first >= second);
}

function toNumber(value: Data, operator: string): number {
  if (typeof value !== 'number') {
    throw new ProgramError(
      'fault',
      `operator ${operator} needs numbers here, got ${describeValue(value)}`,
    );
  }

  return value;
}

function createScope(parent: Scope | undefined): Scope {
  return { names: new Map(), parent };
}
