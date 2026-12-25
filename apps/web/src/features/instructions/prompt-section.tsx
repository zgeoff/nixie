import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TEMPLATE_PART } from './constants.ts';
import { formatPromptName } from './format-prompt-name.ts';
import { listShownTexts } from './list-shown-texts.ts';
import { PromptHistory } from './prompt-history.tsx';
import { ResetControl } from './reset-control.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { PromptRead, TextDraft } from './types.ts';

export interface PromptSectionProps {
  readonly prompt: string;

  // false for a prompt you changed that this nixie no longer has
  readonly isHere: boolean;
}

// One prompt with its parts in order, then the layout and the history.
export function PromptSection(props: PromptSectionProps): ReactNode {
  const nixie = useNixieClient();
  const [drafts, setDrafts] = useState<Readonly<Record<string, TextDraft | null>>>({});
  const [saved, setSaved] = useState<number | null>(null);
  const read = useQuery(buildOperationQuery(nixie, 'instructions.read', { prompt: props.prompt }));
  const shown = read.data !== undefined && 'parts' in read.data ? read.data : null;
  const name = formatPromptName(props.prompt);

  const updateDraft = (part: string, draft: TextDraft | null): void => {
    setDrafts((held) => ({ ...held, [part]: draft }));
  };

  return (
    <article aria-label={name} className={pageStyles.stack}>
      <h2 className={pageStyles.heading}>{name}</h2>
      {read.isPending ? <p className={pageStyles.muted}>Loading the prompt…</p> : null}
      {read.isError ? (
        <p role="alert">The prompt did not load. {describeCallError(read.error)}</p>
      ) : null}
      {shown === null ? null : (
        <>
          <UnusedNote isHere={props.isHere} onSaved={setSaved} read={shown} />
          <SafetyNote safety={shown.safety} />
          <SavedNote version={saved} />
          {listShownTexts(shown).map((text) =>
            props.isHere || text.yours !== null ? (
              <TextSection
                draft={drafts[text.part ?? ''] ?? null}
                key={text.part}
                name={`${text.label} in ${name}`}
                onDraft={(draft) => {
                  updateDraft(text.part ?? '', draft);
                }}
                onSaved={setSaved}
                prompt={props.prompt}
                text={text}
                version={shown.version}
              />
            ) : null,
          )}
          <PromptHistory
            onUse={(change) => {
              updateDraft(change.part ?? '', { text: change.after, base: shown.version });
            }}
            prompt={props.prompt}
          />
        </>
      )}
    </article>
  );
}

interface UnusedNoteProps {
  readonly read: PromptRead;
  readonly isHere: boolean;
  readonly onSaved: (version: number) => void;
}

// Says that your words are not in use and which part or value is gone, with a reset beside each.
function UnusedNote(props: UnusedNoteProps): ReactNode {
  const read = props.read;

  if (read.isUsed) {
    return null;
  }

  if (!props.isHere) {
    return (
      <p role="alert">
        This nixie has no such prompt, so none of these words are in use. Reset each part to clear
        them.
      </p>
    );
  }

  const byPart = Map.groupBy(read.issues, (issue) =>
    issue.path[0] === 'parts' ? (issue.path[1] ?? TEMPLATE_PART) : TEMPLATE_PART,
  );

  return (
    <div className={pageStyles.stack} role="alert">
      <p>
        nixie uses its built-in words for this prompt, because yours name something that is gone.
        Change or reset each part below, and nixie uses the rest again.
      </p>
      <ul className={pageStyles.list}>
        {[...byPart].map(([part, issues]) => (
          <li className={pageStyles.row} key={part}>
            <span>{issues.map((issue) => issue.message).join('. ')}</span>
            <ResetControl
              label={`${part === TEMPLATE_PART ? 'Layout' : part}, which nixie can't use`}
              onDone={props.onSaved}
              part={part}
              prompt={read.prompt}
              version={read.version}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

interface SafetyNoteProps {
  readonly safety: PromptRead['safety'];
}

function SafetyNote(props: SafetyNoteProps): ReactNode {
  return match(props.safety)
    .with('replaced', () => (
      <p role="note">
        Your words stand in for the safety part, which keeps text from outside from steering the
        assistant.
      </p>
    ))
    .with('left-out', () => (
      <p role="note">
        Your layout leaves out the safety part, which keeps text from outside from steering the
        assistant.
      </p>
    ))
    .with('built-in', null, () => null)
    .exhaustive();
}
