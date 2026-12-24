import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { timeMethods } from './pick-refused-construct.ts';

export interface TextLiteral {
  readonly node: ASTNode;
  readonly text: string;

  // whether an address can go on after the text, as with startsWith
  readonly isCut: boolean;
}

interface Reading {
  // the name that holds the destinations here: their own, or a loop's name for one of them
  readonly place: string | null;

  // whether the text here is compared with a destination
  readonly isCompared: boolean;
  readonly isCut: boolean;
}

const START: Reading = { place: 'destinations', isCompared: false, isCut: false };

const COMPARISONS: ReadonlySet<string> = new Set(['==', '!=', '<', '<=', '>', '>=', 'in']);

// The texts that a condition compares with the destinations, in the order it writes them.
export function collectPlaceLiterals(
  node: ASTNode,
  reading: Reading = START,
): readonly TextLiteral[] {
  if (node.op === 'value') {
    return reading.isCompared && typeof node.args === 'string'
      ? [{ node, text: node.args, isCut: reading.isCut }]
      : [];
  }

  // The name of a field, such as args["to"], is compared with nothing.
  if (node.op === '[]') {
    return collectPlaceLiterals(node.args[0], reading);
  }

  if (node.op === 'rcall') {
    return collectMethodLiterals(node.args, reading);
  }

  // Each comparison decides for its own sides, so one inside another says nothing of the other.
  const inner = COMPARISONS.has(node.op)
    ? { ...reading, isCompared: isReadingPlace(node, reading.place), isCut: false }
    : reading;

  return collectConditionChildren(node).flatMap((child) => collectPlaceLiterals(child, inner));
}

type MethodArgs = readonly [string, ASTNode, readonly ASTNode[]];

const LOOPS: ReadonlySet<string> = new Set(['exists', 'all']);
const TEXT_CHECKS: ReadonlySet<string> = new Set(['startsWith', 'endsWith', 'contains']);

function collectMethodLiterals(args: MethodArgs, reading: Reading): readonly TextLiteral[] {
  const [name, target, params] = args;

  if (LOOPS.has(name)) {
    return collectLoopLiterals(target, params, reading);
  }

  // a time zone is no place
  if (name in timeMethods) {
    return collectPlaceLiterals(target, reading);
  }

  if (!TEXT_CHECKS.has(name)) {
    return [target, ...params].flatMap((child) => collectPlaceLiterals(child, reading));
  }

  const isCompared = [target, ...params].some((child) => isReadingPlace(child, reading.place));
  const inner = { ...reading, isCompared, isCut: false };

  return [
    ...collectPlaceLiterals(target, inner),
    ...params.flatMap((param) =>
      collectPlaceLiterals(param, { ...inner, isCut: name !== 'endsWith' }),
    ),
  ];
}

// A loop over the destinations gives each of them its own name, which hides any other use of it.
function collectLoopLiterals(
  target: ASTNode,
  params: readonly ASTNode[],
  reading: Reading,
): readonly TextLiteral[] {
  const [variable, ...predicate] = params;
  const isOverPlaces = isReadingPlace(target, reading.place);
  const element = variable?.op === 'id' ? variable.args : null;
  const inner = { ...START, place: isOverPlaces ? element : null };

  return [
    ...collectPlaceLiterals(target, reading),
    ...predicate.flatMap((child) => collectPlaceLiterals(child, inner)),
  ];
}

function isReadingPlace(node: ASTNode, place: string | null): boolean {
  // a place that picks an item of something else, such as args[destinations[0]], is not compared
  if (node.op === '[]') {
    return isReadingPlace(node.args[0], place);
  }

  return (
    (node.op === 'id' && node.args === place) ||
    collectConditionChildren(node).some((child) => isReadingPlace(child, place))
  );
}
