import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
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
    <section
      aria-labelledby={headingID}
      className={css({
        padding: { base: '12px', md: '18px' },
        backgroundColor: 'bg.card',
        borderRadius: 'panel',
        marginTop: '12px',
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '12px',
        '& h4': { textStyle: 'panelTitle' },
      })}
    >
      <h4 id={headingID}>Charges of {props.label}</h4>
      <div className={pageStyles.actions}>
        {PERIOD_LABELS.map((row) => (
          <button
            aria-pressed={row.period === period}
            className={css({
              borderRadius: 'round',
              paddingInline: '12px',
              minHeight: '44px',
              textStyle: 'menuItem',
              _hover: { backgroundColor: 'bg.slip' },
              '&[aria-pressed=true]': { backgroundColor: 'bright.sky', color: 'text.onBright' },
            })}
            key={row.period}
            onClick={() => {
              setPeriod(row.period);
            }}
            type="button"
          >
            {row.label}
          </button>
        ))}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading the charges…</p> : null}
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
          <ol className={pageStyles.list}>
            {read.data.charges.map((charge) => (
              <li
                key={charge.key}
                className={css({
                  fontVariantNumeric: 'tabular-nums',
                  paddingBlock: '10px',
                  borderBottomWidth: '1px',
                  borderColor: 'border.hairline',
                })}
              >
                <ShownTime atMs={charge.atMs} />:{' '}
                {charge.dollars === null
                  ? 'unknown price'
                  : formatAmount(charge.dollars, props.shown)}
                {charge.isCredited ? ', given back' : ''}
              </li>
            ))}
          </ol>
          <p className={pageStyles.muted}>
            <Link className={pageStyles.link} to="/activity">
              Activity
            </Link>{' '}
            shows what each use did.
          </p>
        </>
      )}
    </section>
  );
}
