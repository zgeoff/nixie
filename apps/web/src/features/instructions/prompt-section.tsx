import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatPromptName } from './format-prompt-name.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { listShownTexts } from './list-shown-texts.ts';
import { PromptHistory } from './prompt-history.tsx';
import { ResetControl } from './reset-control.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { OnPromptPreview, PromptRead, TextDraft } from './types.ts';

export interface PromptSectionProps {
  readonly prompt: string;
  readonly onPreview?: OnPromptPreview | undefined;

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

  const history = useQuery({
    ...buildOperationQuery(nixie, 'instructions.versions', { prompt: props.prompt }),
    enabled: false,
  });

  const updateDraft = (part: string, draft: TextDraft | null): void => {
    setDrafts((held) => ({ ...held, [part]: draft }));
  };

  if (shown !== null) {
    const open = Object.entries(drafts);

    const left = open.filter(
      ([part, draft]) =>
        draft === null ||
        !isForgottenDraft(draft, {
          version: shown.version,
          words: findYours(shown, part),
          versions: history.isError ? [] : history.data?.versions,
        }),
    );

    if (left.length < open.length) {
      setDrafts(Object.fromEntries(left));
    }
  }

  return (
    <article
      aria-label={name}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        minWidth: '0',
        gap: '16px',
        paddingBlock: '20px',
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <h2 className={css({ textStyle: 'panelTitle' })}>{name}</h2>
        {props.isHere ? (
          <span
            className={css({
              textStyle: 'noteStrong',
              backgroundColor: 'bg.slip',
              borderRadius: 'round',
              paddingInline: '3',
              paddingBlock: '1',
            })}
          >
            Every agent
          </span>
        ) : null}
      </div>
      {read.isPending ? <p className={pageStyles.muted}>Loading the prompt…</p> : null}
      {read.isError ? (
        <p role="alert">
          The prompt did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            type="button"
            label="Try again"
            kind="plain"
            size="small"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {shown === null ? null : (
        <>
          <UnusedNote isHere={props.isHere} name={name} onSaved={setSaved} read={shown} />
          <SafetyNote safety={shown.safety} />
          <SavedNote version={saved} />
          {listShownTexts(shown).map((text) =>
            props.isHere || text.yours !== null ? (
              <TextSection
                canReset={props.isHere}
                draft={drafts[text.part ?? ''] ?? null}
                key={text.part}
                name={`${text.label} in ${name}`}
                onDraft={(draft) => {
                  updateDraft(text.part ?? '', draft);
                }}
                onSaved={setSaved}
                onPreview={props.onPreview}
                prompt={props.prompt}
                text={text}
                version={shown.version}
              />
            ) : null,
          )}
          <PromptHistory
            isEditing={(part) => (drafts[part ?? ''] ?? null) !== null}
            onUse={(change, source) => {
              updateDraft(change.part ?? '', {
                source,
                text: change.after,
                start: change.after,
                base: shown.version,
                yours: findYours(shown, change.part ?? ''),
              });
            }}
            prompt={props.prompt}
          />
        </>
      )}
    </article>
  );
}

// Your words for one part of the prompt, or null for none.
function findYours(read: PromptRead, part: string): string | null {
  return listShownTexts(read).find((text) => (text.part ?? '') === part)?.yours ?? null;
}

interface UnusedNoteProps {
  readonly name: string;
  readonly read: PromptRead;
  readonly isHere: boolean;
  readonly onSaved: (version: number) => void;
}

// Says that your words are not in use and which part or value is gone, with a reset of the whole
// prompt.
function UnusedNote(props: UnusedNoteProps): ReactNode {
  const read = props.read;

  if (read.isUsed) {
    return null;
  }

  return (
    <div className={pageStyles.stack} role="alert">
      {props.isHere ? (
        <>
          <p>
            nixie uses its built-in words for this prompt, because yours name something that is
            gone. Change what is wrong, or reset the whole prompt.
          </p>
          <ul className={pageStyles.list}>
            {read.issues.map((issue) => (
              <li key={`${issue.path.join('.')} ${issue.message}`}>{issue.message}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          This nixie has no such prompt, so none of these words are in use. Reset the whole prompt
          to clear them.
        </p>
      )}
      <div className={pageStyles.actions}>
        <ResetControl
          label={`all of ${props.name}`}
          onDone={props.onSaved}
          prompt={read.prompt}
          version={read.version}
        />
      </div>
    </div>
  );
}

const warning = css({
  borderInlineStartWidth: '4px',
  borderColor: 'bright.yellow',
  paddingInlineStart: '3',
  textStyle: 'listDetail',
});

interface SafetyNoteProps {
  readonly safety: PromptRead['safety'];
}

function SafetyNote(props: SafetyNoteProps): ReactNode {
  return match(props.safety)
    .with('replaced', () => (
      <p role="note" className={warning}>
        Your words stand in for the safety part, which keeps text from outside from steering the
        assistant.
      </p>
    ))
    .with('left-out', () => (
      <p role="note" className={warning}>
        Your changes leave out the safety part, which keeps text from outside from steering the
        assistant.
      </p>
    ))
    .with('built-in', null, () => null)
    .exhaustive();
}
