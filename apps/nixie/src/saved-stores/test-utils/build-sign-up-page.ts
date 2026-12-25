import { buildControl } from '@heynixie/computer/test-utils';
import type { FakePage } from '@heynixie/computer/test-utils';
import { STORY_SIGN_UP } from './constants.ts';

// A page with a username at E4, a new password at E5 and the button that submits both at E6.
export function buildSignUpPage(): FakePage {
  const origin = new URL(STORY_SIGN_UP).origin;

  const field = { origin, depth: 0, postsTo: origin, form: -1, skipped: null };

  return {
    title: 'Join the orchard shop',
    controls: [
      buildControl({ control: 'E4', role: 'textbox', name: 'Email', frame: STORY_SIGN_UP }),
      buildControl({
        control: 'E5',
        role: 'textbox',
        name: 'New password',
        frame: STORY_SIGN_UP,
        takesPassword: true,
      }),
      buildControl({ control: 'E6', name: 'Join', frame: STORY_SIGN_UP }),
    ],
    fields: [
      { ...field, control: 'E4', role: 'username' },
      { ...field, control: 'E5', role: 'new-password' },
    ],
  };
}
