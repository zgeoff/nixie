import {
  Badge,
  Empty,
  Inline,
  List,
  Loading,
  Row,
  SegmentedControl,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PERIOD_LABELS } from './constants.ts';
import { CostFigure } from './cost-figure.tsx';
import { noteStyles } from './note-styles.ts';
import type { Period, Shown, ShownTool } from './types.ts';

export interface ToolChargesProps {
  readonly tool: ShownTool;
  readonly period: Period;
  readonly day: string;
  readonly shown: Shown;
}

// Each charge of a tool in the day, the week or the month that runs now.
export function ToolCharges(props: ToolChargesProps): ReactNode {
  const nixie = useNixieClient();
  const period = props.period;
  const tool = props.tool;
  const navigate = useNavigate();
  const charges = buildOperationQuery(nixie, 'spending.list-charges', { tool: tool.tool, period });

  // Each period runs until a midnight, so a new day reads its own charges.
  const read = useQuery({ ...charges, queryKey: [...charges.queryKey, props.day] });

  return (
    <>
      <Inline gap="loose">
        <SegmentedControl<Period>
          label="Charge period"
          options={PERIOD_LABELS}
          value={period}
          onChange={(next) => {
            void navigate({
              to: '/spending',
              search: { tool: tool.tool, period: next },
              replace: true,
            });
          }}
        />
        <CostFigure
          dollars={tool.used[period]}
          unpriced={tool.unpriced[period]}
          shown={props.shown}
          unit="charge"
        />
      </Inline>
      <p className={noteStyles}>Totals exclude credited charges. Weeks start on Monday.</p>
      {read.isPending ? <Loading>Loading the charges…</Loading> : null}
      <ReadProblem read={read}>
        {read.data === undefined
          ? 'The charges did not load.'
          : 'The charges did not reload. These are the previous ones.'}
      </ReadProblem>
      {read.data === undefined ? null : (
        <>
          {read.data.charges.length === 0 ? <Empty>No charges.</Empty> : null}
          {read.data.isCut ? <p>Only the newest charges are here.</p> : null}
          <List
            aria-label={`Charges for ${tool.label}, newest first`}
            density="compact"
            key={period}
          >
            {read.data.charges.toReversed().map((charge) => (
              <Row
                end={
                  charge.dollars === null ? (
                    'unknown price'
                  ) : (
                    <div className={css({ textAlign: 'end' })}>
                      <CostFigure
                        dollars={charge.dollars}
                        unpriced={0}
                        shown={props.shown}
                        unit="charge"
                      />
                    </div>
                  )
                }
                key={charge.key}
                mark={charge.isCredited ? <Badge tone="plain">Credited back</Badge> : null}
                title={<ShownTime atMs={charge.atMs} />}
              />
            ))}
          </List>
        </>
      )}
    </>
  );
}
