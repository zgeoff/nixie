// What a tool that declares each effect does. Rules name these effects, so the meaning of each is
// part of what a rule's author agrees to.
export const effectNames = [
  // reads the user's data or nixie's own state
  'read',

  // reads outside content or calls an outside service, such as a web page, search results or a
  // drawn image
  'fetch',

  // writes inside nixie, such as a note or a message to the user, or reads a file on the
  // assistant's computer
  'note',

  // creates, edits, retires or pins a memory item
  'memory_write',

  // changes data that can be restored, in the user's outside service or in nixie, such as a mail
  // wake rule
  'write',

  // removes data for good, in an outside service or in nixie's own records
  'delete',

  // reaches a person or service other than the user, such as a mail, or clicks anything but a plain
  // link in the browser
  'send',

  // spends the user's money with a merchant
  'spend',

  // fills a vault entry's password into a site, or changes it there
  'sign_in',

  // adds an origin to a vault entry
  'account_origin',

  // signs the assistant up for an account
  'account_create',

  // creates, changes or removes a job or a wake rule
  'schedule',

  // runs code in a fresh sandbox with no network and no credentials
  'code_run',

  // runs a command in the assistant's computer
  'computer_run',

  // takes the computer back while the user holds it
  'computer_take_back',

  // starts, joins or stops a coding session outside nixie, which nixie does not see call by call
  'coding_start',

  // acts on a physical device
  'device',

  // downloads an npm package that a page in a device region can load
  'install_package',

  // adds or loosens an allow rule, removes a deny or ask rule, adds a lift, or raises a place's
  // trust
  'policy_widen',

  // removes or tightens an allow rule, adds a deny or ask rule, or lowers a place's trust
  'policy_narrow',

  // raises a budget
  'budget_raise',

  // lowers a budget
  'budget_lower',

  // writes decrypted personal data out of nixie to a place the user picks
  'export',
] as const;
