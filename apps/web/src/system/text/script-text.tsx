import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { TextAction } from '../design/text-action/text-action.tsx';
import { SourceCode } from './source-code.tsx';

interface ScriptTextProps {
  readonly text: string;
}

const panel = css({
  minWidth: '0',
  maxWidth: 'full',
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
});

const toolbar = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  paddingInline: '3',
  minHeight: '44px',
  color: 'text.muted',
  textStyle: 'noteStrong',
});

const source = css({
  paddingInline: '3',
  paddingBottom: '3',
  whiteSpace: 'pre',
  maxWidth: 'full',
  overflowX: 'auto',
  scrollbarWidth: 'thin',
  fontFamily: 'mono',
  fontSize: '13px',
  lineHeight: '1.6',
  tabSize: 2,
});

// Show the recorded text immediately. A late import or a formatting error must never hide it.
export function ScriptText(props: ScriptTextProps): ReactNode {
  const text = props.text;
  const block = useRef<HTMLPreElement>(null);
  const [result, setResult] = useState<{ original: string; formatted: string } | null>(null);
  const [isOriginal, setOriginal] = useState(false);

  useEffect(() => {
    let open = true;

    const readFormattedScript = async (): Promise<void> => {
      try {
        const formatter = await import('./run-script-formatter.ts');

        if (!open) {
          return;
        }

        // Allow for the padding and roughly nine pixels per character in the inspector.
        const width = block.current?.clientWidth ?? 0;
        const columns = width === 0 ? 80 : Math.max(24, Math.min(80, Math.floor((width - 24) / 9)));

        const formatted = await formatter.runScriptFormatter(text, columns);

        if (open && formatted !== text) {
          setResult({ original: text, formatted });
        }
      } catch {
        // Invalid or partial scripts stay as recorded, as do scripts opened offline.
      }
    };

    void readFormattedScript();

    return () => {
      open = false;
    };
  }, [text]);

  const formatted = result?.original === text ? result.formatted : null;

  return (
    <div className={panel}>
      <div className={toolbar}>
        JavaScript
        {formatted === null ? null : (
          <TextAction
            size="quiet"
            onClick={() => {
              setOriginal(!isOriginal);
            }}
          >
            {isOriginal ? 'Show formatted' : 'Show original'}
          </TextAction>
        )}
      </div>
      <pre className={source} ref={block} tabIndex={0}>
        <SourceCode language="javascript" text={isOriginal ? text : (formatted ?? text)} />
      </pre>
    </div>
  );
}
