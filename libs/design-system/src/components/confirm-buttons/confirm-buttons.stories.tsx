import { ConfirmButtons } from './confirm-buttons.tsx';

const meta = { title: 'Parts / Confirm buttons' };

export default meta;

export function Forget() {
  return (
    <ConfirmButtons
      cancelLabel="Keep it"
      confirmLabel="Forget it"
      onCancel={() => {}}
      onConfirm={() => {}}
      question="Forget it for good?"
    />
  );
}
