import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ModelCosts } from './model-costs.tsx';
import { PaidTool } from './paid-tool.tsx';
import { ShowInForm } from './show-in-form.tsx';

// What nixie spent: each paid tool with its allowances, then each model.
export function SpendingPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'spending.read', {}));
  const spending = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Spending</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading what nixie spent…</p> : null}
      {read.isError ? (
        <p role="alert">
          The spending did not load. {describeCallError(read.error)}{' '}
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
          {spending.tools.length === 0 ? null : (
            <section aria-labelledby="spending-tools" className={pageStyles.stack}>
              <h2 className={pageStyles.subheading} id="spending-tools">
                Paid tools
              </h2>
              <p className={pageStyles.muted}>
                Each use costs money. At its allowance a tool stops, until the next day, week or
                month, or until you raise it. When one use costs more than an allowance, no new day
                helps: raise that allowance.
              </p>
              <ul className={pageStyles.list}>
                {spending.tools.map((tool) => (
                  <PaidTool key={tool.tool} shown={spending.shown} tool={tool} />
                ))}
              </ul>
            </section>
          )}
          <ModelCosts models={spending.models} shown={spending.shown} />
          {spending.shown === null ? null : (
            <ShowInForm key={spending.shown.currency} shown={spending.shown} />
          )}
        </>
      )}
    </main>
  );
}
