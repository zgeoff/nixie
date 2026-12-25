import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatDate } from './format-date.ts';
import { ModelCosts } from './model-costs.tsx';
import { PaidTool } from './paid-tool.tsx';
import { ShowInForm } from './show-in-form.tsx';

export interface SpendingPageProps {
  readonly providerNames: ReadonlyMap<string, string>;
}

// What nixie spent: each paid tool with its allowances, then each model.
export function SpendingPage(props: SpendingPageProps): ReactNode {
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
          {spending.lostThrough === null ? null : (
            <p role="alert">
              nixie can&apos;t read every charge up to{' '}
              {formatDate(spending.lostThrough, spending.day)}. Each allowance starts again with the
              first new day, week or month after that.
            </p>
          )}
          {spending.tools.length === 0 ? null : (
            <section aria-labelledby="spending-tools" className={pageStyles.stack}>
              <h2 className={pageStyles.subheading} id="spending-tools">
                Paid tools
              </h2>
              <p className={pageStyles.muted}>
                Each use of these tools costs money. A tool that has used up an allowance stops
                until the next day, week or month, or until you raise that allowance. When one use
                costs more than an allowance, only raising it helps.
              </p>
              <ul className={pageStyles.list}>
                {spending.tools.map((tool) => (
                  <PaidTool
                    key={tool.tool}
                    shown={spending.shown}
                    today={spending.day}
                    tool={tool}
                  />
                ))}
              </ul>
            </section>
          )}
          <ModelCosts
            models={spending.models}
            providerNames={props.providerNames}
            shown={spending.shown}
          />
          {spending.shown === null ? null : (
            <ShowInForm key={spending.shown.currency} shown={spending.shown} today={spending.day} />
          )}
        </>
      )}
    </main>
  );
}
