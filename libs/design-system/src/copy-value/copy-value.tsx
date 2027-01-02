import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useId, useRef, useState } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';

const boxStyles = css({
  alignItems: 'center',
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  columnGap: '3',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  minWidth: '0',
  padding: '3',
  rowGap: '2',
});

const valueStyles = css({
  display: 'block',
  fontFamily: 'mono',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
  userSelect: 'all',
});

const answerStyles = css({ gridColumn: '1 / -1', textStyle: 'note' });

interface CopyValueProps {
  readonly label: string;
  readonly value: string;
}

// A value to paste somewhere else. A page that nixie serves with no TLS has no clipboard, so a copy
// that fails selects the value for the person's own copy.
export function CopyValue(props: CopyValueProps): ReactNode {
  const labelID = useId();
  const valueRef = useRef<HTMLElement>(null);
  const [copy, setCopy] = useState<{ value: string; isDone: boolean } | null>(null);
  const isShown = copy?.value === props.value;
  const isDone = isShown && copy.isDone;

  const handleCopy = async () => {
    const result = await toSettledResult(writeClipboard(props.value));

    const isCopied = result.status === 'fulfilled';

    if (!isCopied && valueRef.current !== null) {
      globalThis.getSelection()?.selectAllChildren(valueRef.current);
    }

    setCopy({ isDone: isCopied, value: props.value });
  };

  return (
    <div aria-labelledby={labelID} className={boxStyles} role="group">
      <div className={css({ minWidth: '0' })}>
        <span className={css({ textStyle: 'noteStrong' })} id={labelID}>
          {props.label}
        </span>
        <code className={valueStyles} ref={valueRef}>
          {props.value}
        </code>
      </div>
      <Pressable
        aria-describedby={labelID}
        kind="plain"
        label="Copy"
        onClick={() => void handleCopy()}
        size="small"
        {...(isDone ? { icon: 'tick' as const } : {})}
      />
      {isShown && (
        <p className={answerStyles} role={isDone ? 'status' : 'alert'}>
          {isDone
            ? 'Copied.'
            : 'Your browser did not copy it. It is selected, so copy it yourself.'}
        </p>
      )}
    </div>
  );
}

// An async function, so that a browser with no clipboard rejects instead of throwing
async function writeClipboard(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
