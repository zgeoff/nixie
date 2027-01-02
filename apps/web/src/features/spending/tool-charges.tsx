import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PERIOD_LABELS } from './constants.ts';
import { formatAmount } from './format-amount.ts';
import type { Period, Shown } from './types.ts';

export interface ToolChargesProps {
  readonly tool: string;
  readonly label: string;
  readonly day: string;
  readonly shown: Shown;
}

// Each charge of a tool in the day, the week or the month that runs now.
export function ToolCharges(props: ToolChargesProps): ReactNode {
  const nixie = useNixieClient();
  const headingID = useId();
  const [period, setPeriod] = useState<Period>('day');
  const charges = buildOperationQuery(nixie, 'spending.list-charges', { tool: props.tool, period });

  // Each period runs until a midnight, so a new day reads its own charges.
  const read = useQuery({ ...charges, queryKey: [...charges.queryKey, props.day] });

  return (
    <SlippedCard variant="panel">
      <section
        aria-labelledby={headingID}
        className={css({
          padding: { base: '8px', md: '18px' },
          backgroundColor: 'bg.card',
          borderRadius: 'panel',
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          gap: '12px',
          '& h4': { textStyle: 'panelTitle' },
        })}
      >
        <div className={pageStyles.rowHeader}>
          <h4 id={headingID}>Charges for {props.label}</h4>
          <Link className={pageStyles.sectionLink} to="/activity">
            Activity
          </Link>
        </div>
        <SegmentedControl<Period>
          label="Charge period"
          options={PERIOD_LABELS}
          value={period}
          onChange={setPeriod}
        />
        {read.isPending ? (
          <p role="status" className={pageStyles.muted}>
            Loading the charges…
          </p>
        ) : null}
        {read.isError ? (
          <p role="alert">
            The charges did not load. {describeRequestError(read.error)}{' '}
            <button
              className={pageStyles.button}
              onClick={() => {
                void read.refetch();
              }}
              type="button"
            >
              Load them again
            </button>
          </p>
        ) : null}
        {read.data === undefined ? null : (
          <>
            {read.data.charges.length === 0 ? <p>No charges.</p> : null}
            {read.data.isCut ? <p>Only the newest charges are here.</p> : null}
            <ol
              aria-label={`Charges for ${props.label}, newest first`}
              tabIndex={read.data.charges.length > 0 ? 0 : undefined}
              key={period}
              className={css({
                maxHeight: '48dvh',
                overflowY: 'auto',
                paddingInlineEnd: '6px',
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
                    '& time': { textStyle: 'listDetail', color: 'text.muted' },
                    '& strong': { textAlign: 'end', textStyle: 'panelTitle' },
                    fontVariantNumeric: 'tabular-nums',
                    paddingBlock: '10px',
                    borderBottomWidth: '1px',
                    borderColor: 'border.hairline',
                  })}
                >
                  <ShownTime atMs={charge.atMs} />
                  <strong>
                    {charge.dollars === null
                      ? 'unknown price'
                      : formatAmount(charge.dollars, props.shown)}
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
      </section>
    </SlippedCard>
  );
}
