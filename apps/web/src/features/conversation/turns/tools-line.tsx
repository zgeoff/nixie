import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID } from '../../../system/types.ts';
import { collectShownItems } from './collect-shown-items.ts';
import { formatToolsLine } from './format-tools-line.ts';
import { ToolItem } from './tool-item.tsx';
import type { TurnEntry } from './types.ts';

export interface ToolsLineProps {
  readonly entry: Extract<TurnEntry, { kind: 'tools' }>;
  readonly threadID?: InboxID | undefined;
}

const list = css({ display: 'flex', flexDirection: 'column', gap: '1', paddingInlineStart: '4' });
const opened = css({ display: 'flex', flexDirection: 'column', gap: '2', paddingBlock: '1' });

// Tools that followed each other, in one closed line. The last line of a turn has its totals too, and
// opens to what each module's part of the model's request held.
export function ToolsLine(props: ToolsLineProps): ReactNode {
  const modules = useWebModules();
  const [isOpen, setOpen] = useState(false);
  const entry = props.entry;
  const shown = collectShownItems(entry.totals?.shownItems ?? [], modules);

  const line = formatToolsLine(
    entry.tools,
    entry.totals,
    shown.map((part) => part.view.formatCount(part.items.length)),
  );

  if (entry.tools.length === 0 && shown.length === 0) {
    return <p>{line}</p>;
  }

  return (
    <details
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary className={css({ cursor: 'pointer' })}>{line}</summary>
      {isOpen ? (
        <div className={opened}>
          {entry.tools.length === 0 ? null : (
            <ul aria-label="Tools" className={list}>
              {entry.tools.map((tool, index) => (
                <ToolItem key={index} tool={tool} />
              ))}
            </ul>
          )}
          {shown.map((part) => (
            <section
              aria-label={part.view.formatCount(part.items.length)}
              key={part.view.namespace}
            >
              <part.view.View
                items={part.items}
                threadID={props.threadID ?? CONVERSATION_THREAD_ID}
                untilMs={entry.totals?.endedAtMs ?? null}
              />
            </section>
          ))}
        </div>
      ) : null}
    </details>
  );
}
