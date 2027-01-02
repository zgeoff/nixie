import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PERIOD_LABELS } from './constants.ts';
import { CostFigure } from './cost-figure.tsx';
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
  const headingID = useId();
  const period = props.period;
  const tool = props.tool;
  const navigate = useNavigate();
  const charges = buildOperationQuery(nixie, 'spending.list-charges', { tool: tool.tool, period });

  // Each period runs until a midnight, so a new day reads its own charges.
  const read = useQuery({ ...charges, queryKey: [...charges.queryKey, props.day] });

  return (
    <section aria-labelledby={headingID} className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading} id={headingID}>
          Charges for {tool.label}
        </h1>
      </div>
      <div className={pageStyles.rowHeader}>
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
      </div>
      <p className={pageStyles.muted}>Totals exclude credited charges. Weeks start on Monday.</p>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the charges…
        </p>
      ) : null}
      {read.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">
            {read.data === undefined
              ? 'The charges did not load.'
              : 'Showing the previous charges.'}{' '}
            {describeRequestError(read.error)}
          </p>
          <Pressable
            label="Retry"
            size="small"
            kind="plain"
            disabled={read.isFetching}
            onClick={() => {
              void read.refetch();
            }}
          />
        </div>
      ) : null}
      {read.data === undefined ? null : (
        <>
          {read.data.charges.length === 0 ? <p>No charges.</p> : null}
          {read.data.isCut ? <p>Only the newest charges are here.</p> : null}
          <ol
            aria-label={`Charges for ${tool.label}, newest first`}
            key={period}
            className={css({
              listStyle: 'none',
            })}
          >
            {read.data.charges.toReversed().map((charge) => (
              <li
                key={charge.key}
                className={css({
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: '12px',
                  '& time': { textStyle: 'listDetail', color: 'text.muted', textWrap: 'balance' },
                  '& strong': { textAlign: 'end', textStyle: 'panelTitle' },
                  fontVariantNumeric: 'tabular-nums',
                  paddingBlock: '10px',
                  borderBottomWidth: '1px',
                  borderColor: 'border.hairline',
                })}
              >
                <ShownTime atMs={charge.atMs} />
                <strong>
                  {charge.dollars === null ? (
                    'unknown price'
                  ) : (
                    <CostFigure
                      dollars={charge.dollars}
                      unpriced={0}
                      shown={props.shown}
                      unit="charge"
                    />
                  )}
                  {charge.isCredited ? (
                    <span
                      className={css({
                        display: 'block',
                        textStyle: 'note',
                        color: 'text.muted',
                      })}
                    >
                      Credited back
                    </span>
                  ) : null}
                </strong>
              </li>
            ))}
          </ol>
        </>
      )}
      <Link className={pageStyles.sectionLink} to="/activity">
        Activity
      </Link>
    </section>
  );
}
