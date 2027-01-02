import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatDate } from './format-date.ts';
import { ModelCosts } from './model-costs.tsx';
import { PaidTool } from './paid-tool.tsx';
import { pickDayReadInterval } from './pick-day-read-interval.ts';
import { ToolCosts } from './tool-costs.tsx';

// What nixie spent: each paid tool, then each model.
export function SpendingPage(): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'spending.read', {}),
    refetchInterval: (query) => pickDayReadInterval(query.state),
  });

  const spending = read.data;
  const rate = spending?.shown?.rate ?? null;

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Spending</h1>
        {spending ? (
          <time
            className={css({ textStyle: 'panelTitle', color: 'text.muted' })}
            dateTime={spending.day}
          >
            {formatDate(spending.day, spending.day)}
          </time>
        ) : null}
      </header>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading what nixie spent…
        </p>
      ) : null}
      {read.isError ? (
        <p role="alert">
          The spending did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {spending === undefined ? null : (
        <>
          {spending.issues.map((issue) => (
            <p key={issue} role="alert">
              {issue}
            </p>
          ))}
          <p className={pageStyles.muted}>
            Prices are in US dollars.{' '}
            {rate ? (
              <>
                On {formatDate(rate.date, spending.day)}, 1 {spending.shown?.currency} was worth{' '}
                {`$${rate.dollars}`}.
              </>
            ) : null}
            {spending.shown?.rate === null ? (
              <>nixie has no exchange rate for {spending.shown.currency} yet.</>
            ) : null}
          </p>
          <section aria-labelledby="spending-tools" className={pageStyles.stack}>
            <h2 className={pageStyles.subheading} id="spending-tools">
              Paid tools
            </h2>
            {spending.tools.length === 0 ? (
              <p>You have no paid tools.</p>
            ) : (
              <>
                <p className={pageStyles.muted}>
                  Weeks start on Monday. Totals leave out credited charges. Set any spending cap
                  with your provider. nixie won’t stop a tool because of its cost.
                </p>
                {spending.tools.length > 1 ? (
                  <ToolCosts
                    tools={spending.tools}
                    label="All paid tools"
                    shown={spending.shown}
                    total
                  />
                ) : null}
                <ul className={pageStyles.list}>
                  {spending.tools.map((tool) => (
                    <PaidTool
                      onlyTool={spending.tools.length === 1}
                      day={spending.day}
                      key={tool.tool}
                      shown={spending.shown}
                      tool={tool}
                    />
                  ))}
                </ul>
              </>
            )}
          </section>
          <ModelCosts models={spending.models} shown={spending.shown} />
        </>
      )}
    </main>
  );
}
