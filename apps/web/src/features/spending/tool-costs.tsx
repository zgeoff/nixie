import type { ReactNode } from 'react';
import { buildTotalDollars } from './build-total-dollars.ts';
import { PERIOD_LABELS } from './constants.ts';
import { PeriodCosts } from './period-costs.tsx';
import type { Shown, ShownTool } from './types.ts';

interface ToolCostsProps {
  readonly tools: readonly ShownTool[];
  readonly label: string;
  readonly shown: Shown;
  readonly total: boolean;
}

export function ToolCosts(props: ToolCostsProps): ReactNode {
  const [single] = props.tools;

  const costs = PERIOD_LABELS.map((period) => ({
    label: period.label,
    charges:
      props.tools.length === 1 && single !== undefined
        ? { tool: single.tool, period: period.value }
        : undefined,
    dollars: buildTotalDollars(props.tools.map((tool) => tool.used[period.value])),
    unpriced: props.tools.reduce((sum, tool) => sum + tool.unpriced[period.value], 0),
  }));

  return (
    <PeriodCosts
      label={props.label}
      costs={costs}
      shown={props.shown}
      unit="charge"
      total={props.total}
    />
  );
}
