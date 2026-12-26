import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatDate } from './format-date.ts';
import { ModelCosts } from './model-costs.tsx';
import { PaidTool } from './paid-tool.tsx';
import { pickDayReadInterval } from './pick-day-read-interval.ts';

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
      <h1 className={pageStyles.heading}>Spending</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading what nixie spent…</p> : null}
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
          {rate === null ? null : (
            <p className={pageStyles.muted}>
              Amounts in {spending.shown?.currency} are at the rate of{' '}
              {formatDate(rate.date, spending.day)}.
            </p>
          )}
          {spending.tools.length === 0 ? null : (
            <section aria-labelledby="spending-tools" className={pageStyles.stack}>
              <h2 className={pageStyles.subheading} id="spending-tools">
                Paid tools
              </h2>
              <p className={pageStyles.muted}>
                Each use of these tools costs money. nixie shows the cost and never stops a tool for
                it. To cap what a tool may cost, set a cap at its provider.
              </p>
              <ul className={pageStyles.list}>
                {spending.tools.map((tool) => (
                  <PaidTool day={spending.day} key={tool.tool} shown={spending.shown} tool={tool} />
                ))}
              </ul>
            </section>
          )}
          <ModelCosts models={spending.models} shown={spending.shown} />
        </>
      )}
    </main>
  );
}
