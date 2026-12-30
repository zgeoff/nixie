import { SECRET_ATTRIBUTE } from '../browser/constants.ts';

// Functions that read one element of a page, for the scripts that run inside it. A page's text is
// read and an act is checked by the same ones, so an unchanged control always reads the same. The
// browser has no DOM types here, so it is a string.
export const ELEMENT_SCRIPT = `
  const marks = new RegExp('[' + String.fromCharCode(0xe000) + '-' + String.fromCharCode(0xe002) + ']', 'g');
  const clean = (value) => String(value).replace(marks, '');
  const isHidden = (el) => {
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden' || el.hasAttribute('hidden');
  };
  // A page shows a shadow root in place of its host's own children.
  const childrenOf = (node) => {
    if (node.shadowRoot) return node.shadowRoot.childNodes;
    const given = node.tagName === 'SLOT' ? node.assignedNodes() : [];
    return given.length > 0 ? given : node.childNodes;
  };
  // innerText leaves out what a slot was given
  const wordsOf = (el) => ((el.innerText || '') + ' ' + [...el.querySelectorAll('slot')]
    .filter((slot) => slot.assignedNodes().length > 0)
    .flatMap((slot) => slot.assignedNodes({ flatten: true }))
    .map((node) => node.nodeType === 3 ? node.textContent : node.nodeType !== 1 || isHidden(node) ? '' : node.innerText)
    .join('')).trim();
  const isWebLink = (el) => el.tagName === 'A' && /^https?:/i.test(el.href || '');
  const kindOf = (el) => (el.tagName === 'INPUT' ? el.type || 'text' : '').toLowerCase();
  const formOf = (el) => el.form || el.closest('form');
  const nameOf = (el) => {
    const labelled = el.labels && el.labels[0] ? el.labels[0].innerText : '';
    const isPush = ['submit', 'button', 'reset'].includes(kindOf(el));
    const text = el.getAttribute('aria-label') || labelled || el.getAttribute('placeholder') ||
      (el.tagName === 'SELECT' ? '' : wordsOf(el)) || (isPush ? el.value : '') ||
      el.getAttribute('name') || el.getAttribute('title') || el.getAttribute('alt') || '';
    return clean(text).trim().replace(/\\s+/g, ' ').slice(0, 80);
  };
  const ownRoles = ['link', 'button', 'textbox', 'combobox', 'checkbox', 'radio', 'tab', 'menuitem'];
  const roleOf = (el) => {
    const tag = el.tagName;
    if (isWebLink(el)) return 'link';
    if (tag === 'BUTTON') return 'button';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'INPUT') {
      const kind = kindOf(el);
      if (['submit', 'button', 'reset', 'image'].includes(kind)) return 'button';
      if (kind === 'checkbox' || kind === 'radio') return kind;
      if (kind === 'file') return 'file';
      return kind === 'hidden' ? null : 'textbox';
    }
    const role = el.getAttribute('role');
    if (ownRoles.includes(role)) return role;
    if (el.isContentEditable && !(el.parentElement && el.parentElement.isContentEditable)) return 'textbox';
    return el.hasAttribute('onclick') || (tag === 'A' && el.hasAttribute('download')) ? 'button' : null;
  };
  const isPlainLink = (el) => isWebLink(el) && !el.hasAttribute('onclick') &&
    el.getAttribute('role') !== 'button' && !formOf(el);
  const isPassword = (el) => kindOf(el) === 'password' ||
    /(?:^|\\s)(?:current|new)-password/i.test(el.getAttribute('autocomplete') || '');
  const isSecret = (el) => isPassword(el) || el.hasAttribute('${SECRET_ATTRIBUTE}') ||
    /(?:^|\\s)(?:cc-|one-time-code)/i.test(el.getAttribute('autocomplete') || '');
  const valueOf = (el, role) => {
    if (isSecret(el)) return null;
    if (el.tagName === 'SELECT') return clean([...el.selectedOptions].map((option) => option.label).join(', '));
    if (kindOf(el) === 'checkbox' || kindOf(el) === 'radio') return el.checked ? 'checked' : 'unchecked';
    if (role !== 'textbox') return null;
    return clean(el.isContentEditable ? el.innerText : el.value || '').slice(0, 200);
  };
  const readControl = (el) => {
    const role = roleOf(el);
    return {
      role,
      name: nameOf(el),
      value: valueOf(el, role),
      address: isWebLink(el) ? el.href : null,
      isPlainLink: isPlainLink(el),
      takesPassword: isPassword(el),
    };
  };
  const submitsForm = (el) => (el.tagName === 'BUTTON' && el.type === 'submit') ||
    ['submit', 'image'].includes(kindOf(el));
  const postsToOf = (el) => {
    const form = formOf(el);
    if (!form) return null;
    const own = submitsForm(el) ? el.getAttribute('formaction') : null;
    // A named field can hide the form's action property.
    const action = own ?? form.getAttribute('action') ?? '';
    try { return new URL(action || location.href, document.baseURI).origin; } catch { return 'null'; }
  };
  const submitOriginOf = (el) => submitsForm(el) ? postsToOf(el) : null;
`;
