import { MessageBox } from './message-box.tsx';

const meta = { title: 'Parts / Message box' };

export default meta;

export function Rest() {
  return <MessageBox onSend={() => {}} />;
}

export function Focus() {
  return <MessageBox data-focus-visible onSend={() => {}} />;
}
