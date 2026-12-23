import { Trace } from '../trace/trace.tsx';
import { Reply } from './reply.tsx';

const meta = { title: 'Parts / Reply' };

export default meta;

export function Rest() {
  return (
    <Reply>
      <p>Towel's set for Wednesday at 9 pm, when you pack your bag anyway.</p>
    </Reply>
  );
}

export function WithTrace() {
  return (
    <Reply trace={<Trace items={['action']} words="Added 1 reminder" />}>
      <p>I can hold a locker for you.</p>
      <p>It's free to cancel until noon on the day.</p>
    </Reply>
  );
}
