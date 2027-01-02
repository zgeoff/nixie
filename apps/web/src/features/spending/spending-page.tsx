import {
  Empty,
  List,
  Loading,
  Notice,
  Page,
  PageHeader,
  Row,
  Section,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PERIOD_LABELS } from './constants.ts';
import { formatDate } from './format-date.ts';
import { ModelCosts } from './model-costs.tsx';
import { noteStyles } from './note-styles.ts';
import { pickDayReadInterval } from './pick-day-read-interval.ts';
import { ToolCharges } from './tool-charges.tsx';
import { ToolCosts } from './tool-costs.tsx';
import type { ChargeSearch, SpendingRead } from './types.ts';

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
  const title = useRef<HTMLHeadingElement>(null);

  // Changing period should still return the reader to the original amount.
  const origin = useRef<ChargeSearch | null>(null);

  useLayoutEffect(() => {
    if (typeof toolName === 'string' && period !== undefined) {
      if (origin.current === null) {
        origin.current = { tool: toolName, period };
        title.current?.focus();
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

    const target = opener ?? title.current;

    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }, [toolName, period]);

  const rate = spending?.shown?.rate ?? null;

  return (
    <Page ref={main}>
      <PageHeader
        actions={
          selected === undefined ? null : (
            <PressLink arrow kind="plain" label="Activity" size="small" to="/activity" />
          )
        }
        back={detail === null ? null : <BackLink label="Spending" search={{}} to="/spending" />}
        facts={
          spending === undefined ? null : (
            <>
              <time dateTime={spending.day}>{formatDate(spending.day, spending.day)}</time>
              {' · '}Prices are in US dollars.{' '}
              {rate ? (
                <>
                  On {formatDate(rate.date, spending.day)}, 1 {spending.shown?.currency} was worth{' '}
                  {`$${rate.dollars}`}.
                </>
              ) : null}
              {spending.shown?.rate === null ? (
                <>nixie has no exchange rate for {spending.shown.currency} yet.</>
              ) : null}
            </>
          )
        }
        titleRef={title}
        title={selected === undefined ? 'Spending' : `Charges for ${selected.label}`}
      />
      {read.isPending ? <Loading>Loading what nixie spent…</Loading> : null}
      <ReadProblem read={read}>
        {spending === undefined
          ? 'The spending did not load.'
          : 'The spending did not reload. This is the previous report.'}
      </ReadProblem>
      {spending === undefined ? null : (
        <>
          {spending.issues.map((issue) => (
            <div key={issue} role="alert">
              <Notice tone="yellow">{issue}</Notice>
            </div>
          ))}
          {detail !== null && selected === undefined ? (
            <div role="alert">
              <Empty>This tool isn’t in the spending report.</Empty>
            </div>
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
              <PaidTools shown={spending.shown} tools={spending.tools} />
              <ModelCosts models={spending.models} shown={spending.shown} />
            </>
          ) : null}
        </>
      )}
    </Page>
  );
}

function PaidTools(props: Pick<SpendingRead, 'shown' | 'tools'>): ReactNode {
  const tools = props.tools;
  const shown = props.shown;
  const hasTotal = tools.length > 1;

  return (
    <Section title="Paid tools">
      {tools.length === 0 ? (
        <Empty>You have no paid tools.</Empty>
      ) : (
        <>
          <p className={noteStyles}>
            Weeks start on Monday. Totals exclude credited charges. Set spending caps with your
            provider.
          </p>
          {hasTotal ? <ToolCosts tools={tools} label="All paid tools" shown={shown} total /> : null}
          <List>
            {tools.map((tool) => (
              <Row aria-label={tool.label} key={tool.tool} title={tool.label} titleLevel={3}>
                <ToolCosts tools={[tool]} label={tool.label} shown={shown} total={!hasTotal} />
              </Row>
            ))}
          </List>
        </>
      )}
    </Section>
  );
}
