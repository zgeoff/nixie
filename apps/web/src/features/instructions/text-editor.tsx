import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickStaleVersion } from './pick-stale-version.ts';
import type { OnPromptPreview, TextDraft } from './types.ts';
import { useInstructionsEdit } from './use-instructions-edit.ts';

export interface TextEditorProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly onPreview?: OnPromptPreview | undefined;
  readonly part: string | null;
  readonly label: string;
  readonly values: readonly string[];
  readonly draft: TextDraft;
  readonly onChange: (draft: TextDraft) => void;
  readonly onClosed: () => void;
  readonly onSaved: (version: number) => void;
}

const draftBox = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: '16px',
  lineHeight: '1.55',
  borderRadius: 'panelField',
  backgroundColor: 'canvas',
  padding: '14px',
  resize: 'vertical',
  width: 'full',
});

// Writes the whole text of one part, or of the persona. A save after someone else changed the part
// is refused, and the draft stays for you to save over the newer version.
export function TextEditor(props: TextEditorProps): ReactNode {
  const draft = {
    prompt: props.prompt,
    ...(props.part === null ? {} : { part: props.part }),
    version: props.draft.base,
    body: props.draft.text,
  };

  const change = useInstructionsEdit(props.draft.base, (version) => {
    props.onPreview?.(draft, 'clear');
    props.onSaved(version);
  });

  const edit = change.edit;
  const isReading = useCatchingUp('instructions.read');
  const isReadingHistory = useCatchingUp('instructions.versions');

  const isSavingBlocked =
    edit.isPending || isReading || (props.draft.source !== undefined && isReadingHistory);

  const stale = edit.isError ? pickStaleVersion(edit.error) : null;

  const writeDraft = (base: number | null): void => {
    edit.mutate({
      ...draft,
      ...(props.agentID === undefined ? {} : { agentID: props.agentID }),
      version: base,
    });
  };

  return (
    <SlippedCard variant="panel">
      <div
        className={css({
          padding: { base: '14px', md: '20px' },
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          minWidth: '0',
        })}
      >
        <textarea
          aria-label={`New text of ${props.label}`}
          className={draftBox}
          onChange={(event) => {
            props.onChange({ ...props.draft, text: event.target.value });
          }}
          placeholder={`Write the new text for ${props.label}`}
          rows={12}
          value={props.draft.text}
        />
        {props.values.length === 0 ? null : (
          <p className={pageStyles.muted}>
            nixie fills in these names: {props.values.map((value) => `{{ ${value} }}`).join(', ')}
          </p>
        )}
        <div className={pageStyles.actions}>
          {props.onPreview === undefined ? null : (
            <Pressable
              size="medium"
              kind="plain"
              label="Preview edit"
              onClick={() => {
                props.onPreview?.(draft, 'show');
              }}
              type="button"
            />
          )}
          <Pressable
            kind="sky"
            size="medium"
            label={edit.isPending ? 'Saving…' : 'Save'}
            disabled={isSavingBlocked}
            onClick={() => {
              writeDraft(props.draft.base);
            }}
            type="button"
          />
          <Pressable
            size="medium"
            kind="plain"
            label="Cancel"
            disabled={edit.isPending}
            onClick={() => {
              props.onPreview?.(draft, 'clear');
              props.onClosed();
            }}
            type="button"
          />
        </div>
        <PressWait press={change.press} />
        {edit.isError && stale === null ? (
          <p role="alert">{describePressError('The text was not saved.', edit.error)}</p>
        ) : null}
        {stale === null ? null : (
          <div className={pageStyles.confirmation} role="alert">
            <span>
              This text changed while you edited it, so nothing was saved. Your draft is kept. Read
              what changed in the history, then save your draft over it.
            </span>
            <button
              disabled={isSavingBlocked}
              onClick={() => {
                props.onChange({ ...props.draft, start: null, base: stale.current });

                writeDraft(stale.current);
              }}
              type="button"
            >
              Save over it
            </button>
          </div>
        )}
      </div>
    </SlippedCard>
  );
}
