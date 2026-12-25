import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatDate } from './format-date.ts';
import type { Shown } from './types.ts';
import { useSpendingChange } from './use-spending-change.ts';

export interface ShowInFormProps {
  readonly shown: NonNullable<Shown>;
  readonly today: string;
}

// Sets the second currency that each figure shows in.
export function ShowInForm(props: ShowInFormProps): ReactNode {
  const currency = props.shown.currency;
  const rate = props.shown.rate;
  const [draft, setDraft] = useState(currency ?? '');
  const [isRefused, setRefused] = useState(false);
  const saving = useSpendingChange('spending.show-in', currency);

  return (
    <section aria-labelledby="spending-show-in" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="spending-show-in">
        Also show in
      </h2>
      <form
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          const typed = draft.trim().toUpperCase();
          const isCode = /^[A-Z]{3}$/u.test(typed);

          setRefused(!isCode);

          if (isCode) {
            saving.mutate({ currency: typed });
          }
        }}
      >
        <label htmlFor="spending-currency">Currency</label>
        <input
          autoComplete="off"
          id="spending-currency"
          maxLength={3}
          onChange={(event) => {
            setDraft(event.target.value);
            setRefused(false);
          }}
          placeholder="EUR"
          value={draft}
        />
        <button className={pageStyles.button} disabled={saving.isPending} type="submit">
          Save
        </button>
        {currency === null ? null : (
          <button
            className={pageStyles.button}
            disabled={saving.isPending}
            onClick={() => {
              saving.mutate({ currency: null });
            }}
            type="button"
          >
            Dollars alone
          </button>
        )}
      </form>
      {isRefused ? <p role="alert">Write a currency's three letters, such as EUR.</p> : null}
      {currency !== null && rate === null ? (
        <p>There is no rate for {currency}, so figures show in dollars alone.</p>
      ) : null}
      {rate === null ? null : (
        <p className={pageStyles.muted}>At the rate of {formatDate(rate.date, props.today)}.</p>
      )}
      <PressWait press={saving.press} />
      {saving.error === null ? null : (
        <p role="alert">{describePressError('The currency was not changed.', saving.error)}</p>
      )}
    </section>
  );
}
