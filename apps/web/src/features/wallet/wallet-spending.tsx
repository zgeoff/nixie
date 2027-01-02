import {
  Empty,
  Inline,
  List,
  Loading,
  Note,
  Row,
  SegmentedControl,
  TextAction,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface WalletSpendingProps {
  // such as 2026-11
  readonly month: string;
}

const previewSize = 5;

// The month's total for each card, and for each shop, highest first.
export function WalletSpending(props: WalletSpendingProps): ReactNode {
  const nixie = useNixieClient();
  const isCatchingUp = useCatchingUp('wallet.read');
  const [group, setGroup] = useState<'card' | 'shop'>('card');
  const [expanded, setExpanded] = useState(false);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'wallet.read', { month: props.month, limit: 1 }),
    placeholderData: keepPreviousData,
    meta: { hidesOldOnFailure: true },
  });

  const problem = <ReadProblem read={read}>The spending did not load.</ReadProblem>;

  if (read.data === undefined || isCatchingUp) {
    return read.isError ? problem : <Loading>Loading the spending…</Loading>;
  }

  const page = read.data.page;
  const unpriced = page?.unpriced ?? 0;

  const cards = read.data.cards.map((card) => ({
    id: card.entryID,
    label: card.label,
    spent: card.spent,
    detail: card.isLocked ? 'Locked' : null,
  }));

  if (page !== undefined && parseUSD(page.forgottenCards) > 0) {
    cards.push({
      id: 'forgotten',
      label: 'Forgotten cards',
      spent: page.forgottenCards,
      detail: null,
    });
  }

  const shops =
    page?.shops.map((shop) => ({
      id: shop.shop,
      label: shop.shop,
      spent: shop.spent,
      detail: `${String(shop.purchases)} ${shop.purchases === 1 ? 'purchase' : 'purchases'}`,
    })) ?? [];

  const rows =
    group === 'card'
      ? cards.toSorted((left, right) => parseUSD(right.spent) - parseUSD(left.spent))
      : shops;

  const highest = parseUSD(rows[0]?.spent ?? '0');

  return (
    <>
      {problem}
      <Inline gap="loose">
        <SegmentedControl<'card' | 'shop'>
          label="Compare spending"
          onChange={(value) => {
            setGroup(value);
            setExpanded(false);
          }}
          options={[
            { label: 'By card', value: 'card' },
            { label: 'By shop', value: 'shop' },
          ]}
          value={group}
        />
        {read.isPlaceholderData ? <Loading>Loading the month…</Loading> : null}
      </Inline>
      <Note>USD estimates include unconfirmed purchases.</Note>
      {rows.length === 0 ? (
        <Empty>
          {group === 'card' ? 'You have no cards in the Vault.' : 'No shop totals for this month.'}
        </Empty>
      ) : (
        <List
          aria-busy={read.isPlaceholderData}
          aria-label={`Spent per ${group}`}
          density="compact"
        >
          {(expanded ? rows : rows.slice(0, previewSize)).map((row) => (
            <Row
              end={<strong>{row.spent}</strong>}
              facts={row.detail}
              key={row.id}
              title={row.label}
            >
              <div
                aria-hidden="true"
                className={css({
                  backgroundColor: 'bg.slip',
                  borderRadius: 'round',
                  height: '8px',
                })}
              >
                <div
                  className={css({
                    backgroundColor: 'bright.sky',
                    borderRadius: 'round',
                    height: 'full',
                  })}
                  style={{
                    width: highest > 0 ? `${String((100 * parseUSD(row.spent)) / highest)}%` : '0',
                  }}
                />
              </div>
            </Row>
          ))}
        </List>
      )}
      {rows.length > previewSize ? (
        <div>
          <TextAction
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
            }}
            size="medium"
          >
            {expanded ? 'Show fewer' : `Show all ${String(rows.length)} ${group}s`}
          </TextAction>
        </div>
      ) : null}
      {unpriced === 0 ? null : (
        <Note>
          {unpriced} {unpriced === 1 ? 'purchase has' : 'purchases have'} no figure in dollars,
          because nixie had no exchange rate for the day.
        </Note>
      )}
    </>
  );
}

function parseUSD(spent: string): number {
  return Number(spent.replace(/ USD$/u, ''));
}
