import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PERIOD_LABELS } from './constants.ts';
import { formatDate } from './format-date.ts';
import { ModelCosts } from './model-costs.tsx';
import { PaidTool } from './paid-tool.tsx';
import { pickDayReadInterval } from './pick-day-read-interval.ts';
import { ToolCharges } from './tool-charges.tsx';
import { ToolCosts } from './tool-costs.tsx';
import type { ChargeSearch } from './types.ts';

// What nixie spent: each paid tool, then each model.
export function SpendingPage(): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'spending.read', {}),
    refetchInterval: (query) => pickDayReadInterval(query.state),
  });

  const spending = read.data;
  const search: Record<string, unknown> = useSearch({ strict: false });
  const toolName = search['tool'];
  const period = PERIOD_LABELS.find((item) => item.value === search['period'])?.value;

  const detail =
    typeof toolName === 'string' && period !== undefined ? { tool: toolName, period } : null;

  const selected = spending?.tools.find((item) => item.tool === detail?.tool);
  const main = useRef<HTMLElement>(null);

  // Changing period should still return the reader to the original amount.
  const origin = useRef<ChargeSearch | null>(null);

  useLayoutEffect(() => {
    if (typeof toolName === 'string' && period !== undefined) {
      if (origin.current === null) {
        origin.current = { tool: toolName, period };
        main.current?.focus();
        main.current?.scrollIntoView({ block: 'start' });
      }

      return;
    }

    const from = origin.current;

    if (from === null || main.current === null) {
      return;
    }

    origin.current = null;

    const links = main.current.querySelectorAll<HTMLAnchorElement>('a[data-tool]');

    const opener = [...links].find(
      (link) => link.dataset['tool'] === from.tool && link.dataset['period'] === from.period,
    );

    const target = opener ?? main.current;

    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }, [toolName, period]);

  const rate = spending?.shown?.rate ?? null;

  return (
    <main className={pageStyles.page} ref={main} tabIndex={-1}>
      <header className={pageStyles.rowHeader}>
        {detail === null ? (
          <h1 className={pageStyles.heading}>Spending</h1>
        ) : (
          <BackLink label="Spending" to="/spending" search={{}} />
        )}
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
        <div className={pageStyles.actions}>
          <p role="alert">
            {spending === undefined
              ? 'The spending did not load.'
              : 'Showing the previous spending report.'}{' '}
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
          {detail !== null && selected === undefined ? (
            <p role="alert">This tool isn’t in the spending report.</p>
          ) : null}
          {detail !== null && selected !== undefined ? (
            <ToolCharges
              tool={selected}
              period={detail.period}
              day={spending.day}
              shown={spending.shown}
            />
          ) : null}
          {detail === null ? (
            <>
              <section aria-labelledby="spending-tools" className={pageStyles.stack}>
                <h2 className={pageStyles.subheading} id="spending-tools">
                  Paid tools
                </h2>
                {spending.tools.length === 0 ? (
                  <p>You have no paid tools.</p>
                ) : (
                  <>
                    <p className={pageStyles.muted}>
                      Weeks start on Monday. Totals exclude credited charges. Set spending caps with
                      your provider.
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
          ) : null}
        </>
      )}
    </main>
  );
}
