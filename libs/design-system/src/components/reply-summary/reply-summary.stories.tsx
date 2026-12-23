import { ReplySummary } from './reply-summary.tsx';

const meta = { title: 'Parts / Reply summary' };

export default meta;

export function OneThing() {
  return <ReplySummary items={['action']} words="Added 1 event" />;
}

export function TwoThings() {
  return <ReplySummary items={['memory', 'file']} words="1 memory, 1 file, 6 seconds" />;
}

export function ThreeThings() {
  return (
    <ReplySummary items={['memory', 'memory', 'action']} words="2 memories, 1 search, 9 seconds" />
  );
}
