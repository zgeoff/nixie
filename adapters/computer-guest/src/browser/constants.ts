export const VIEWPORT = { width: 1280, height: 800 };

// The attribute that holds a control's name on the page itself, until the page is read again.
export const CONTROL_ATTRIBUTE = 'data-nixie-e';

// Leaves out a CAPTCHA widget that checks a visitor only when they press a button. It asks nothing
// until then, and its callback sends the form.
export const NOT_ON_PRESS = ':not(button, input, [data-size="invisible"])';

// The attribute of a field that nixie typed a secret into. Its value is never read back.
export const SECRET_ATTRIBUTE = 'data-nixie-s';
export const CARD_SECRET_MARK = 'card';

// The attribute that names a frame's place on the page that embeds it.
export const FRAME_ATTRIBUTE = 'data-nixie-f';
export const ACTION_LIMIT_MS = 10_000;
