import { isRecord } from '@zgeoff/std';

interface MeterLimits {
  readonly turns: number | null;
  readonly dollars: number | null;
}

interface LimitChangeInput {
  readonly default: MeterLimits;
  readonly max: MeterLimits;
}

// A meter v1's config set, named as its path under models.limits.taskRun, such as default.turns.
export interface SetMeter {
  readonly path: string;
  readonly value: number;
}

export type PickedLimitChange =
  | { readonly kind: 'none' }
  | { readonly kind: 'unreadable'; readonly detail: string }
  | {
      readonly kind: 'change';
      readonly input: LimitChangeInput;
      readonly meters: readonly SetMeter[];
    };

// v1 set no limit on a meter its config left out, as v2 does, so a config that sets none changes
// nothing. A change names every meter, so a meter v1 left out has no limit in v2 either.
export function pickLimitChange(taskRun: unknown): PickedLimitChange {
  if (taskRun === undefined) {
    return { kind: 'none' };
  }

  if (!isRecord(taskRun)) {
    return { kind: 'unreadable', detail: "models.limits.taskRun isn't a map v1 could read" };
  }

  const defaults = pickLevel('default', taskRun['default']);
  const max = pickLevel('max', taskRun['max']);

  if (defaults.kind === 'unreadable') {
    return defaults;
  }

  if (max.kind === 'unreadable') {
    return max;
  }

  const meters = [...defaults.meters, ...max.meters];

  if (meters.length === 0) {
    return { kind: 'none' };
  }

  return { kind: 'change', input: { default: defaults.limits, max: max.limits }, meters };
}

type PickedLevel =
  | { readonly kind: 'read'; readonly limits: MeterLimits; readonly meters: readonly SetMeter[] }
  | { readonly kind: 'unreadable'; readonly detail: string };

function pickLevel(level: string, value: unknown): PickedLevel {
  if (value === undefined) {
    return { kind: 'read', limits: { turns: null, dollars: null }, meters: [] };
  }

  if (!isRecord(value)) {
    return {
      kind: 'unreadable',
      detail: `models.limits.taskRun.${level} isn't a map v1 could read`,
    };
  }

  const turns = value['turns'];
  const dollars = value['dollars'];

  if (turns !== undefined && !isPositiveInteger(turns)) {
    return {
      kind: 'unreadable',
      detail: `models.limits.taskRun.${level}.turns isn't a whole number above 0`,
    };
  }

  if (dollars !== undefined && !isPositiveNumber(dollars)) {
    return {
      kind: 'unreadable',
      detail: `models.limits.taskRun.${level}.dollars isn't a number above 0`,
    };
  }

  const limits = { turns: turns ?? null, dollars: dollars ?? null };

  return { kind: 'read', limits, meters: collectSetMeters(level, limits) };
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && isPositiveNumber(value);
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function collectSetMeters(level: string, limits: MeterLimits): SetMeter[] {
  return [
    ...(limits.turns === null ? [] : [{ path: `${level}.turns`, value: limits.turns }]),
    ...(limits.dollars === null ? [] : [{ path: `${level}.dollars`, value: limits.dollars }]),
  ];
}
