import type { Tone } from '@heynixie/design-system';
import { RowToggle, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';

export interface ToolRowProps {
  // what the tool worked on and how it ended
  readonly label: string;

  // its place among the tools of a reply
  readonly order?: number | undefined;

  // how it ended, which its number shows
  readonly tone?: Tone;

  // the row keeps its own state when these are left out
  readonly isOpen?: boolean | undefined;
  readonly onToggle?: ((isOpen: boolean) => void) | undefined;

  // what the row opens to, which mounts only then; with none there is nothing to press
  readonly children?: ReactNode;
}

const line = css({
  alignItems: 'baseline',
  display: 'flex',
  gap: '2',
  minHeight: '44px',
  overflowWrap: 'anywhere',
  paddingBlock: '2',
});

const number = css({
  backgroundColor: 'bg.slip',
  borderColor: 'border.slip',
  borderRadius: '8px',
  borderWidth: 'thin',
  color: 'text',
  display: 'inline-grid',
  flexShrink: '0',
  fontVariantNumeric: 'tabular-nums',
  minHeight: '23px',
  minWidth: '23px',
  paddingInline: '1',
  placeItems: 'center',
  textStyle: 'noteStrong',
  _before: { content: 'attr(data-order)' },
  '&:not([data-tone=plain])': { borderColor: 'border.block', color: 'text.onBright' },
  '&[data-tone=sky]': { backgroundColor: 'bright.sky' },
  '&[data-tone=pink]': { backgroundColor: 'bright.pink' },
  '&[data-tone=yellow]': { backgroundColor: 'bright.yellow' },
});

// One tool that a model used, in a list of them. It opens in place.
export function ToolRow(props: ToolRowProps): ReactNode {
  const [isOpenHere, setOpenHere] = useState(false);
  const isOpen = props.isOpen ?? isOpenHere;

  const words = (
    <span className={line}>
      {props.order === undefined ? null : (
        <span
          aria-hidden="true"
          className={number}
          data-order={props.order}
          data-tone={props.tone ?? 'plain'}
        />
      )}
      <span>{props.label}</span>
    </span>
  );

  if (props.children === undefined) {
    return <li>{words}</li>;
  }

  return (
    <li>
      <RowToggle isOpen={isOpen} onToggle={props.onToggle ?? setOpenHere}>
        {words}
      </RowToggle>
      {isOpen ? (
        <div className={css({ paddingBlockEnd: '3' })}>
          <Stack gap="tight">{props.children}</Stack>
        </div>
      ) : null}
    </li>
  );
}
