import { skipToken, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../act/run-read.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import type { ReadAct } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildLaterTimes } from './build-later-times.ts';
import { isLaterAllowed } from './is-later-allowed.ts';
import { parseLocalTime } from './parse-local-time.ts';

export interface QuestionLaterMenuProps {
  // the words of the button that opens the menu, from the question's choice
  readonly label: string;
  readonly isDisabled: boolean;

  // the action's own deadline, after which no time is offered
  readonly deadlineMs: number | null;
  readonly onLater: (untilMs: number) => void;
}

const menu = css({ display: 'flex', flexBasis: '100%', flexDirection: 'column', gap: '2' });
const options = css({ alignItems: 'flex-end', display: 'flex', flexWrap: 'wrap', gap: '2' });
const field = css({ display: 'flex', flexDirection: 'column', fontSize: 'sm', gap: '1' });

// Puts a question off until a time the user picks: in an hour, this evening, tomorrow morning or a
// time of their own, on the clock of the zone nixie is set to.
export function QuestionLaterMenu(props: QuestionLaterMenuProps): ReactNode {
  const nixie = useNixieClient();
  const read: ReadAct = (name, input) => runRead(nixie, name, input);
  const readZone = useWebModules().find((module) => module.readZone !== undefined)?.readZone;

  const nixieZone = useQuery({
    queryKey: ['zone'],
    queryFn: readZone === undefined ? skipToken : () => readZone(read),
  });

  const isCatchingUp = useCatchingUp('kernel.questions');

  // The time the offered ones count from, or null while the menu is closed.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [custom, setCustom] = useState('');

  useEachMinute(() => {
    setNowMs((shownMs) => (shownMs === null ? null : nixie.now()));
  });

  if (nowMs === null) {
    return (
      <button
        disabled={isCatchingUp}
        name="later"
        onClick={() => {
          setNowMs(nixie.now());
        }}
        type="button"
      >
        {props.label}
      </button>
    );
  }

  const zone = nixieZone.data ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;

  const offered = buildLaterTimes(nowMs, zone).filter((later) =>
    isLaterAllowed(nowMs, later.atMs, props.deadlineMs),
  );

  const customMs = parseLocalTime(custom, zone);
  const isCustomAllowed = customMs !== null && isLaterAllowed(nowMs, customMs, props.deadlineMs);

  return (
    <div aria-label="Ask me later" className={menu} role="group">
      <div className={options}>
        {offered.map((later) => (
          <button
            disabled={props.isDisabled}
            key={later.label}
            onClick={() => {
              props.onLater(later.atMs);
            }}
            type="button"
          >
            {later.label}
          </button>
        ))}
      </div>
      <div className={options}>
        <label className={field}>
          Custom time ({zone})
          <input
            onChange={(event) => {
              setCustom(event.target.value);
              setNowMs(nixie.now());
            }}
            type="datetime-local"
            value={custom}
          />
        </label>
        <button
          disabled={props.isDisabled || !isCustomAllowed}
          onClick={() => {
            if (customMs !== null) {
              props.onLater(customMs);
            }
          }}
          type="button"
        >
          Ask me then
        </button>
        <button
          disabled={isCatchingUp}
          onClick={() => {
            setNowMs(null);
          }}
          type="button"
        >
          Cancel
        </button>
      </div>
      {custom !== '' && !isCustomAllowed ? (
        <p role="alert">Pick a time from 1 minute to 30 days ahead, before any deadline.</p>
      ) : null}
    </div>
  );
}
