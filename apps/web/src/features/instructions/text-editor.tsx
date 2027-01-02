import { Inline, Notice, Pressable, Stack, TextArea } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pickStaleVersion } from './pick-stale-version.ts';
import type { PreviewJoin, TextDraft } from './types.ts';
import { useInstructionsEdit } from './use-instructions-edit.ts';

export interface TextEditorProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly preview?: PreviewJoin | undefined;
  readonly part: string | null;
  readonly label: string;
  readonly values: readonly string[];
  readonly draft: TextDraft;
  readonly onChange: (draft: TextDraft) => void;
  readonly onClosed: () => void;
  readonly onSaved: (version: number) => void;
}

// Writes the whole text of one part, or of the persona. A save after someone else changed the part
// is refused, and the draft stays for you to save over the newer version.
export function TextEditor(props: TextEditorProps): ReactNode {
  const agentID = props.agentID;
  const draft = props.draft;
  const label = props.label;
  const part = props.part;
  const preview = props.preview;
  const prompt = props.prompt;
  const field = useRef<HTMLTextAreaElement>(null);
  const onEdit = preview?.onEdit;
  const isChanged = draft.source !== undefined || draft.text !== draft.start;

  useEffect(() => {
    const editor = field.current;

    editor?.focus();

    return () => {
      if (editor !== null) {
        onEdit?.(editor, null);
      }
    };
  }, [onEdit]);

  useEffect(() => {
    const edited = isChanged
      ? { agentID, label, draft: buildEdit(prompt, part, draft.base, draft.text) }
      : null;

    if (field.current !== null) {
      onEdit?.(field.current, edited);
    }
  }, [agentID, draft.base, draft.text, isChanged, label, onEdit, part, prompt]);

  const change = useInstructionsEdit(draft.base, props.onSaved);
  const edit = change.edit;
  const isReading = useCatchingUp('instructions.read');
  const isReadingHistory = useCatchingUp('instructions.versions');

  const isSavingBlocked =
    edit.isPending || isReading || (draft.source !== undefined && isReadingHistory);

  const stale = edit.isError ? pickStaleVersion(edit.error) : null;

  const writeDraft = (base: number | null): void => {
    edit.mutate({
      ...buildEdit(prompt, part, base, draft.text),
      ...(agentID === undefined ? {} : { agentID }),
    });
  };

  return (
    <Stack>
      <TextArea
        aria-label={`New text of ${label}`}
        font="code"
        hint={
          props.values.length === 0
            ? null
            : `You can use ${props.values.map((value) => `{{ ${value} }}`).join(', ')}`
        }
        label={
          draft.source === undefined ? 'New text' : `New text, from version ${draft.source.version}`
        }
        onChange={(event) => {
          props.onChange({ ...draft, text: event.target.value });
        }}
        readOnly={edit.isPending}
        ref={field}
        rows={12}
        value={draft.text}
      />
      <Inline>
        <Pressable
          disabled={isSavingBlocked}
          kind="sky"
          label={edit.isPending ? 'Saving…' : 'Save'}
          onClick={() => {
            writeDraft(draft.base);
          }}
          size="medium"
        />
        {preview === undefined ? null : (
          <div className={preview.isShown ? css({ lg: { display: 'none' } }) : undefined}>
            <Pressable
              disabled={!isChanged}
              kind="plain"
              label="Preview edit"
              onClick={preview.onOpen}
              size="medium"
            />
          </div>
        )}
        <Pressable
          disabled={edit.isPending}
          kind="plain"
          label="Cancel"
          onClick={props.onClosed}
          size="medium"
        />
      </Inline>
      <PressWait press={change.press} />
      {stale === null ? (
        <PressError error={edit.error}>The text was not saved.</PressError>
      ) : (
        <div role="alert">
          <Notice
            action={
              <Pressable
                disabled={isSavingBlocked}
                kind="pink"
                label="Save over it"
                onClick={() => {
                  props.onChange({ ...draft, start: null, base: stale.current });

                  writeDraft(stale.current);
                }}
                size="small"
              />
            }
            tone="pink"
          >
            This text changed while you edited it, so nothing was saved. Your draft is kept. Read
            what changed in the history, then save your draft over it.
          </Notice>
        </div>
      )}
    </Stack>
  );
}

function buildEdit(prompt: string, part: string | null, version: number | null, body: string) {
  return { prompt, ...(part === null ? {} : { part }), version, body };
}
