import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../design/pressable/pressable.tsx';
import { TextAction } from '../design/text-action/text-action.tsx';
import { TextField } from '../design/text-field/text-field.tsx';
import { pageStyles } from '../shell/page-styles.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useNixieZone } from '../utils/use-nixie-zone.ts';
import { buildLaterTimes } from './build-later-times.ts';
import { formatLocalTime } from './format-local-time.ts';
import { isLaterAllowed } from './is-later-allowed.ts';
import { parseLocalTime } from './parse-local-time.ts';
import { useLaterSettings } from './use-later-settings.ts';

export interface QuestionLaterMenuProps {
  // the words of the button that opens the menu, from the question's choice
  readonly label: string;
  readonly isDisabled: boolean;

  // The card keeps the time while folded. Null means the user has closed the menu.
  readonly custom: string | null;
  readonly onCustom: (custom: string | null) => void;

  // the action's own deadline, after which no time is offered
  readonly deadlineMs: number | null;
  readonly onLater: (untilMs: number) => void;

  // What the user can write before choosing one of the times.
  readonly children?: ReactNode;
}

const menu = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  flexBasis: 'full',
  minWidth: '0',
  gap: '3',
  borderTopWidth: '1px',
  borderColor: 'border.hairline',
  paddingTop: '3',
});

// Puts a question off until a time the user picks: in an hour, the next evening, tomorrow morning or a
// time of their own, on the clock of the zone nixie is set to.
export function QuestionLaterMenu(props: QuestionLaterMenuProps): ReactNode {
  const nixie = useNixieClient();
  const zone = useNixieZone();
  const settings = useLaterSettings();
  const toggle = useRef<HTMLButtonElement>(null);
  const [nowMs, setNowMs] = useState(() => nixie.now());
  const custom = props.custom;
  const isOpen = custom !== null;

  useEachMinute(() => {
    if (isOpen) {
      setNowMs(nixie.now());
    }
  });

  const button = (
    <TextAction
      ref={toggle}
      disabled={props.isDisabled}
      name="later"
      size="quiet"
      aria-expanded={isOpen}
      onClick={() => {
        const next = isOpen ? null : '';

        setNowMs(nixie.now());

        props.onCustom(next);
      }}
    >
      {isOpen ? 'Cancel' : props.label}
    </TextAction>
  );

  if (custom === null) {
    return button;
  }

  if (zone === null) {
    return (
      <>
        {button}
        <p className={pageStyles.muted} aria-live="polite">
          Loading the time zone…
        </p>
      </>
    );
  }

  const offered = buildLaterTimes(nowMs, zone, settings).filter((later) =>
    isLaterAllowed(nowMs, later.atMs, props.deadlineMs),
  );

  const customMs = parseLocalTime(custom, zone);
  const skipped = customMs !== null && formatLocalTime(customMs, zone) !== custom;

  const isCustomAllowed =
    customMs !== null && !skipped && isLaterAllowed(nowMs, customMs, props.deadlineMs);

  return (
    <>
      {button}
      <div
        aria-label="Ask me later"
        className={menu}
        role="group"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !props.isDisabled) {
            event.stopPropagation();
            props.onCustom(null);
            toggle.current?.focus();
          }
        }}
      >
        <p className={css({ textStyle: 'panelTitle' })}>When should nixie ask again?</p>
        {props.children}
        {offered.length === 0 ? null : (
          <div className={pageStyles.actions}>
            {offered.map((later) => (
              <Pressable
                kind="plain"
                size="small"
                disabled={props.isDisabled}
                key={later.label}
                onClick={() => {
                  props.onLater(later.atMs);
                }}
                label={later.label}
              />
            ))}
          </div>
        )}
        <TextField
          label={`Custom time (${zone})`}
          onChange={(event) => {
            props.onCustom(event.target.value);

            setNowMs(nixie.now());
          }}
          disabled={props.isDisabled}
          type="datetime-local"
          value={custom}
          {...(custom === '' || isCustomAllowed
            ? {}
            : {
                error: skipped
                  ? `The clocks in ${zone} skip that time. Pick another.`
                  : 'Pick a time from 1 minute to 30 days ahead, before any deadline.',
              })}
        />
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="small"
            disabled={props.isDisabled || !isCustomAllowed}
            onClick={() => {
              if (customMs !== null) {
                props.onLater(customMs);
              }
            }}
            label="Ask me then"
          />
        </div>
      </div>
    </>
  );
}
