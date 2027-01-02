import { Badge, Loading, Notice, Section } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TEMPLATE_PART } from './constants.ts';
import { formatPromptName } from './format-prompt-name.ts';
import { isForgottenDraft } from './is-forgotten-draft.ts';
import { listShownTexts } from './list-shown-texts.ts';
import { PromptHistory } from './prompt-history.tsx';
import { ResetControl } from './reset-control.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextSection } from './text-section.tsx';
import type { PreviewJoin, PromptRead, ShownText, TextDraft } from './types.ts';

export interface PromptSectionProps {
  readonly prompt: string;
  readonly preview?: PreviewJoin | undefined;

  // false for a prompt you changed that this nixie no longer has
  readonly isHere: boolean;

  // Given, the layout gets a section of its own above it.
  readonly afterLayout?: ReactNode;
}

// One prompt with its layout, parts and history.
export function PromptSection(props: PromptSectionProps): ReactNode {
  const nixie = useNixieClient();
  const [drafts, setDrafts] = useState<Readonly<Record<string, TextDraft | null>>>({});

  const [saved, setSaved] = useState<{
    readonly part: string | null;
    readonly version: number;
  } | null>(null);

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

  const texts =
    shown === null
      ? []
      : listShownTexts(shown).filter((text) => props.isHere || text.yours !== null);

  const layout = texts.find((text) => text.part === TEMPLATE_PART);
  const isLayoutApart = props.afterLayout !== undefined;
  const scope = props.isHere ? <Badge tone="plain">Every agent</Badge> : null;

  const readState = (
    <>
      {read.isPending ? <Loading>Loading the prompt…</Loading> : null}
      <ReadProblem read={read}>The prompt did not load.</ReadProblem>
    </>
  );

  const drawText = (text: ShownText): ReactNode => (
    <TextSection
      canReset={props.isHere}
      draft={drafts[text.part ?? ''] ?? null}
      name={`${text.label} in ${name}`}
      onDraft={(draft) => {
        updateDraft(text.part ?? '', draft);
      }}
      onSaved={(version) => {
        setSaved({ part: text.part, version });
      }}
      preview={props.preview}
      prompt={props.prompt}
      saved={saved !== null && saved.part === text.part ? saved.version : null}
      text={text}
      version={shown?.version ?? null}
    />
  );

  return (
    <>
      {isLayoutApart ? (
        <Section
          aria-label={`Layout in ${name}`}
          detail={
            <>
              {scope} {layout === undefined ? null : describeSource(layout)}
            </>
          }
          title="Layout"
        >
          {readState}
          {layout === undefined ? null : drawText(layout)}
        </Section>
      ) : null}
      {props.afterLayout}
      <Section detail={scope} title={name}>
        {isLayoutApart ? null : readState}
        {shown === null ? null : (
          <>
            <UnusedNote
              isHere={props.isHere}
              name={name}
              onSaved={(version) => {
                setSaved({ part: null, version });
              }}
              read={shown}
            />
            <SafetyNote safety={shown.safety} />
            <SavedNote version={saved !== null && saved.part === null ? saved.version : null} />
            {texts
              .filter((text) => !isLayoutApart || text !== layout)
              .map((text) => (
                <Section
                  aria-label={`${text.label} in ${name}`}
                  detail={describeSource(text)}
                  key={text.part}
                  level={3}
                  size="group"
                  title={text.label}
                >
                  {drawText(text)}
                </Section>
              ))}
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
      </Section>
    </>
  );
}

// Your words for one part of the prompt, or null for none.
function findYours(read: PromptRead, part: string): string | null {
  return listShownTexts(read).find((text) => (text.part ?? '') === part)?.yours ?? null;
}

function describeSource(text: ShownText): string {
  if (text.builtIn === null) {
    return 'Yours, for a part that this nixie no longer has';
  }

  return text.yours === null ? 'Built in' : 'Yours';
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
    <div role="alert">
      <Notice
        action={
          <ResetControl
            label={`all of ${props.name}`}
            onDone={props.onSaved}
            prompt={read.prompt}
            version={read.version}
          />
        }
        tone="pink"
      >
        {props.isHere ? (
          <>
            <p>
              nixie uses its built-in words for this prompt, because yours name something that is
              gone. Change what is wrong, or reset the whole prompt.
            </p>
            {read.issues.map((issue) => (
              <p key={`${issue.path.join('.')} ${issue.message}`}>{issue.message}</p>
            ))}
          </>
        ) : (
          <p>
            This nixie has no such prompt, so none of these words are in use. Reset the whole prompt
            to clear them.
          </p>
        )}
      </Notice>
    </div>
  );
}

interface SafetyNoteProps {
  readonly safety: PromptRead['safety'];
}

function SafetyNote(props: SafetyNoteProps): ReactNode {
  const change = match(props.safety)
    .with('replaced', () => 'Your words stand in for')
    .with('left-out', () => 'Your changes leave out')
    .with('built-in', null, () => null)
    .exhaustive();

  return change === null ? null : (
    <Notice tone="yellow">
      <p role="note">
        {change} the safety part, which keeps text from outside from steering the assistant.
      </p>
    </Notice>
  );
}
