import { css, cx } from '@heynixie/styled-system';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { ConfirmButtons } from '../confirm-buttons/confirm-buttons.tsx';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { MessageBubble } from '../message-bubble/message-bubble.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';
import { TextAction } from '../text-action/text-action.tsx';
import type { MemoryItem } from '../types.ts';

// inside the card's border, which the browser draws 1 wide
const insideStyles = css({
  _phone: { paddingBottom: '9', paddingInline: '[11px]', paddingTop: '[11px]' },
  paddingBottom: '22',
  paddingInline: '[19px]',
  paddingTop: '[19px]',
});

const fieldStyles = css({
  _focusVisible: { outline: '[none]' },
  _phone: { paddingBlock: '[13px]', paddingInline: '[13px]', textStyle: 'panelFieldPhone' },
  backgroundColor: '[transparent]',
  borderColor: 'border.slip',
  borderRadius: 'panelField',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  color: 'text',
  display: 'block',
  fieldSizing: 'content',
  overflowWrap: 'anywhere',
  paddingBlock: '[13.5px]',
  paddingInline: '[17px]',
  resize: 'none',
  textStyle: 'panelField',
  width: 'full',
});

// the old words slide in under the new ones, and what is below moves with them
const oldStyles = css({
  '&[data-changed=true]': { gridTemplateRows: '[1fr]' },
  display: 'grid',
  gridTemplateRows: '[0fr]',
  transitionDuration: 'open',
  transitionProperty: '[grid-template-rows]',
  transitionTimingFunction: 'open',
});

const oldInsideStyles = css({ overflow: 'hidden' });

const oldWordsStyles = css({
  _phone: { fontSize: '[15.5px]', lineHeight: '[22px]', paddingInline: '14' },
  color: 'text.muted',
  display: 'block',
  paddingInline: '18',
  paddingTop: '12',
  textDecorationLine: 'line-through',
  textDecorationThickness: '[2px]',
  textStyle: 'menuItem',
});

const answersStyles = css({
  _phone: { gap: '18', marginTop: '14' },
  alignItems: 'center',
  display: 'flex',
  gap: '20',
  marginTop: '[17px]',
});

const underStyles = css({
  _phone: {
    display: 'flex',
    flexDirection: 'column',
    marginInline: '2',
    marginTop: '14',
    paddingTop: '12',
  },
  borderColor: 'border.hairline',
  borderTopStyle: 'solid',
  borderTopWidth: '[1px]',
  columnGap: '24',
  display: 'grid',
  gridTemplateColumns: '[minmax(0, 1fr) 288px]',
  marginTop: '20',
});

const originStyles = css({
  _phone: { display: 'flex', flexDirection: 'column', paddingTop: '0' },
  paddingTop: '[17px]',
});

const originTitleStyles = css({ _phone: { display: 'none' }, textStyle: 'panelTitle' });

const quoteStyles = css({
  _phone: { marginBottom: '10', marginTop: '7', order: 1 },
  marginBottom: '[22px]',
  marginTop: '14',
});

const lineStyles = css({
  _phone: { justifyContent: 'space-between' },
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  gap: '16',
  marginTop: '14',
  textStyle: 'listDetail',
});

const whenStyles = css({ _phone: { marginTop: '0' } });
const relatedStyles = css({ _phone: { height: '44', marginTop: '0', order: 2 } });
const desktopStyles = css({ _phone: { display: 'none' } });
const phoneStyles = css({ _phone: { display: 'inline' }, display: 'none' });

const actionsStyles = css({
  _phone: { display: 'grid', gridTemplateColumns: '[1fr 1fr]', paddingTop: '0' },
  paddingTop: '[11px]',
});

const askStyles = css({
  _phone: {
    borderColor: 'border.hairline',
    borderTopStyle: 'solid',
    borderTopWidth: '[1px]',
    minHeight: '[0]',
    paddingBottom: '8',
    paddingTop: '14',
  },

  // as high as the actions it takes the place of
  minHeight: '[191px]',
  paddingTop: '[17px]',
});

const askTitleStyles = css({ textStyle: 'panelTitle' });

const askNoteStyles = css({
  color: 'text.muted',
  marginBottom: '16',
  marginTop: '4',
  textStyle: 'listDetail',
});

export interface MemoryCardProps extends Omit<
  ComponentProps<'article'>,
  'aria-label' | 'children' | 'className' | 'style'
> {
  readonly memory: MemoryItem;
  readonly onClose: () => void;
  readonly onForget: () => void;
  readonly onKeep: (isKept: boolean) => void;
  readonly onPutAway: (isPutAway: boolean) => void;
  readonly onSave: (text: string) => void;
  readonly onSeeOrigin: () => void;
  readonly onSetEnd: () => void;
  readonly onShowRelated: () => void;

  // other memories that may need the same change, such as 2 that mention Tuesdays
  readonly related?: { readonly count: number; readonly words: string };
}

// One memory, open where it stood in its list so the user can fix it. The old words stay in sight,
// crossed out, until the new ones are saved.
export function MemoryCard(props: MemoryCardProps) {
  const {
    memory,
    onClose,
    onForget,
    onKeep,
    onKeyDown,
    onPutAway,
    onSave,
    onSeeOrigin,
    onSetEnd,
    onShowRelated,
    related,
    ...articleProps
  } = props;

  const [text, setText] = useState(memory.text);
  const [step, setStep] = useState<'asking' | 'kept' | 'resting'>('resting');
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const isChanged = text.trim() !== memory.text;
  const isSaveable = isChanged && text.trim() !== '';

  // the words end where the user goes on typing
  useEffect(() => {
    const field = fieldRef.current;

    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(event);

    if (event.key === 'Escape') {
      onClose();
    }
  };

  // a memory is one line of words, so Enter saves it
  const handleFieldKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();

      if (isSaveable) {
        onSave(text.trim());
      }
    }
  };

  const origin = match(memory.origin)
    .with('email', () => ({ long: 'An email', short: 'From an email' }))
    .with('guess', () => ({ long: 'My own guess', short: 'My guess' }))
    .with('told', () => ({ long: 'You', short: 'You told me' }))
    .with('web', () => ({ long: 'The web', short: 'From the web' }))
    .exhaustive();

  const change =
    memory.changedOn === undefined ? 'Not changed since.' : `Changed on ${memory.changedOn}.`;

  return (
    <article {...articleProps} aria-label={memory.text} onKeyDown={handleKeyDown}>
      <SlippedCard variant="panel">
        <div className={insideStyles}>
          <textarea
            aria-label="What I remember"
            className={fieldStyles}
            onChange={(event) => {
              setText(event.target.value);
            }}
            onKeyDown={handleFieldKeyDown}
            ref={fieldRef}
            rows={1}
            value={text}
          />
          <div aria-hidden={!isChanged} className={oldStyles} data-changed={isChanged}>
            <div className={oldInsideStyles}>
              <del className={oldWordsStyles}>{memory.text}</del>
            </div>
          </div>
          <div className={answersStyles}>
            <Pressable
              disabled={!isSaveable}
              kind="sky"
              label="Save"
              onClick={() => {
                onSave(text.trim());
              }}
              size="medium"
            />
            <TextAction onClick={onClose} size="medium">
              Leave it as it was
            </TextAction>
          </div>
          <div className={underStyles}>
            <div className={originStyles}>
              <h3 className={originTitleStyles}>Where I got it</h3>
              {memory.quote !== undefined && (
                <div className={quoteStyles}>
                  <MessageBubble variant="quote">{memory.quote}</MessageBubble>
                </div>
              )}
              <div className={cx(lineStyles, whenStyles)}>
                <p className={desktopStyles}>
                  {origin.long}, on {memory.learnedOn}. {change}
                </p>
                <p className={phoneStyles}>
                  {origin.short}, on {memory.learnedOn}
                </p>
                <TextAction onClick={onSeeOrigin} size="detail">
                  <span className={desktopStyles}>See the message</span>
                  <span className={phoneStyles}>See it</span>
                </TextAction>
              </div>
              {related !== undefined && (
                <div className={cx(lineStyles, relatedStyles)}>
                  <p>
                    {related.count} more {related.count === 1 ? 'mentions' : 'mention'}{' '}
                    {related.words}
                  </p>
                  <TextAction onClick={onShowRelated} size="detail">
                    Show them
                  </TextAction>
                </div>
              )}
            </div>
            {step === 'asking' ? (
              <div className={askStyles}>
                <p className={askTitleStyles}>Forget it for good?</p>
                <p className={askNoteStyles}>I can't bring it back after that.</p>
                <ConfirmButtons
                  cancelLabel="Keep it"
                  confirmLabel="Forget it"
                  onCancel={() => {
                    setStep('kept');
                  }}
                  onConfirm={onForget}
                  question="Forget it for good?"
                />
              </div>
            ) : (
              <div className={actionsStyles}>
                <Action
                  onClick={() => {
                    onKeep(!memory.isKept);
                  }}
                >
                  {memory.isKept ? 'Take it off my mind' : 'Keep it on my mind'}
                </Action>
                <Action onClick={onSetEnd}>Say when it ends</Action>
                <Action
                  onClick={() => {
                    onPutAway(!memory.isPutAway);
                  }}
                >
                  {memory.isPutAway ? 'Bring it back' : 'Put it away'}
                </Action>
                <Action
                  autoFocus={step === 'kept'}
                  onClick={() => {
                    setStep('asking');
                  }}
                >
                  Forget it for good
                </Action>
              </div>
            )}
          </div>
        </div>
      </SlippedCard>
    </article>
  );
}

const actionStyles = css({
  _first: { borderTopColor: '[transparent]' },
  _phone: { _first: { borderTopColor: 'border.hairline' } },
  alignItems: 'center',
  backgroundColor: '[transparent]',
  borderColor: 'border.hairline',
  borderTopStyle: 'solid',
  borderTopWidth: '[1px]',
  color: 'text',
  cursor: 'pointer',
  display: 'flex',
  height: '[45px]',
  padding: '0',
  textAlign: 'left',
  textStyle: 'more',
  width: 'full',
});

const actionWordsStyles = css({
  'button:is(:hover, [data-hover]) > &': {
    _hoverable: {
      textDecorationLine: 'underline',
      textDecorationThickness: '[1.5px]',
      textUnderlineOffset: '[4px]',
    },
  },
});

interface ActionProps {
  readonly autoFocus?: boolean;
  readonly children: ReactNode;
  readonly onClick: () => void;
}

function Action(props: ActionProps) {
  return (
    <button
      autoFocus={props.autoFocus}
      className={cx(actionStyles, focusRingStyles)}
      onClick={props.onClick}
      type="button"
    >
      <span className={actionWordsStyles}>{props.children}</span>
    </button>
  );
}
