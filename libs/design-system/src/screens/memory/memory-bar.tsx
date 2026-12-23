import { useState } from 'react';
import { ConfirmButtons } from '../../components/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../components/pressable/pressable.tsx';
import { SelectionBar } from '../../components/selection-bar/selection-bar.tsx';
import { TextAction } from '../../components/text-action/text-action.tsx';

interface MemoryBarProps {
  // whether the picked ones are put away already
  readonly isPutAway: boolean;
  readonly onBringBack: (ids: readonly string[]) => void;
  readonly onForget: (ids: readonly string[]) => void;
  readonly onPutAway: (ids: readonly string[]) => void;
  readonly pickedIDs: readonly string[];

  // what the user put away last, while they can still undo it from here
  readonly undoIDs: readonly string[];
}

// What the user can do with the memories they picked, then the way to undo a put away. Forget can't
// be undone, so it asks first, in the same place.
export function MemoryBar(props: MemoryBarProps) {
  const [step, setStep] = useState<'asking' | 'kept' | 'resting'>('resting');
  const count = props.pickedIDs.length;

  if (count === 0) {
    const undoCount = props.undoIDs.length;

    return (
      <SelectionBar
        note="I've stopped using what's put away."
        title={`${undoCount.toLocaleString('en-GB')} put away`}
      >
        <Pressable
          kind="plain"
          label={undoCount === 1 ? 'Bring it back' : 'Bring them back'}
          onClick={() => {
            props.onBringBack(props.undoIDs);
          }}
          size="medium"
        />
      </SelectionBar>
    );
  }

  if (step === 'asking') {
    const them = count === 1 ? 'it' : 'them';

    const question =
      count === 1
        ? 'Forget it for good?'
        : `Forget these ${count.toLocaleString('en-GB')} for good?`;

    return (
      <SelectionBar note={`I can't bring ${them} back after that.`} title={question}>
        <ConfirmButtons
          cancelLabel={`Keep ${them}`}
          confirmLabel={`Forget ${them}`}
          onCancel={() => {
            setStep('kept');
          }}
          onConfirm={() => {
            props.onForget(props.pickedIDs);
          }}
          question={question}
        />
      </SelectionBar>
    );
  }

  const note = props.isPutAway
    ? "I don't use these until you bring them back."
    : "I stop using what's put away. You can bring it back.";

  return (
    <SelectionBar note={note} title={`${count.toLocaleString('en-GB')} picked`}>
      <TextAction
        autoFocus={step === 'kept'}
        onClick={() => {
          setStep('asking');
        }}
        size="medium"
      >
        Forget for good
      </TextAction>
      <TextAction size="medium">Move</TextAction>
      <Pressable
        kind="sky"
        label={props.isPutAway ? 'Bring back' : 'Put away'}
        onClick={() => {
          if (props.isPutAway) {
            props.onBringBack(props.pickedIDs);
          } else {
            props.onPutAway(props.pickedIDs);
          }
        }}
        size="medium"
      />
    </SelectionBar>
  );
}
