import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ReadProblem } from './read-problem.tsx';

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

  const read = useQuery(
    buildOperationQuery(nixie, 'wallet.read', { month: props.month, limit: 1 }),
  );

  if (read.isError) {
    return (
      <ReadProblem
        error={read.error}
        onRetry={() => {
          void read.refetch();
        }}
        sentence="The spending did not load."
      />
    );
  }

  if (read.data === undefined || isCatchingUp) {
    return (
      <p role="status" className={pageStyles.muted}>
        Loading the spending…
      </p>
    );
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
      <div className={pageStyles.rowHeader}>
        <SegmentedControl<'card' | 'shop'>
          label="Compare spending"
          options={[
            { label: 'By card', value: 'card' },
            { label: 'By shop', value: 'shop' },
          ]}
          value={group}
          onChange={(value) => {
            setGroup(value);
            setExpanded(false);
          }}
        />
        <p className={pageStyles.muted}>USD estimates include unconfirmed purchases.</p>
      </div>
      {rows.length === 0 ? (
        <p>
          {group === 'card' ? 'You have no cards in the Vault.' : 'No shop totals for this month.'}
        </p>
      ) : (
        <ul aria-label={`Spent per ${group}`} className={pageStyles.list}>
          {(expanded ? rows : rows.slice(0, previewSize)).map((row) => (
            <li
              key={row.id}
              className={css({
                paddingBlock: '2',
                display: 'grid',
                gap: '1.5',
                gridTemplateColumns: 'minmax(0,1fr)',
              })}
            >
              <div className={pageStyles.rowHeader}>
                <span className={css({ textStyle: 'menuPlace', flex: '1 1 45%' })}>
                  {row.label}
                  {row.detail === null ? null : (
                    <span
                      className={css({
                        color: 'text.muted',
                        textStyle: 'note',
                        marginInlineStart: '2',
                      })}
                    >
                      {row.detail}
                    </span>
                  )}
                </span>
                <span
                  className={css({
                    textStyle: 'panelTitle',
                    fontVariantNumeric: 'tabular-nums',
                    marginInlineStart: 'auto',
                  })}
                >
                  {row.spent}
                </span>
              </div>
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
            </li>
          ))}
        </ul>
      )}
      {rows.length > previewSize ? (
        <div className={css({ paddingBlock: '2' })}>
          <TextAction
            size="medium"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? 'Show fewer' : `Show all ${String(rows.length)} ${group}s`}
          </TextAction>
        </div>
      ) : null}
      {unpriced === 0 ? null : (
        <p className={pageStyles.muted}>
          {unpriced} {unpriced === 1 ? 'purchase has' : 'purchases have'} no figure in dollars,
          because nixie had no exchange rate for the day.
        </p>
      )}
    </>
  );
}

function parseUSD(spent: string): number {
  return Number(spent.replace(/ USD$/u, ''));
}
