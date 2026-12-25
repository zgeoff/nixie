import type { InputOf, OutputOf } from '@heynixie/contract';

export type SpendingRead = OutputOf<'spending.read'>;

export type ShownTool = SpendingRead['tools'][number];

export type ShownModelCost = SpendingRead['models'][number];

export type Shown = SpendingRead['shown'];

export type Period = InputOf<'spending.set-allowance'>['period'];
