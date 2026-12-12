# Spike results: which spans of a message you pasted

This spike records, in a text box, which spans of a message you typed and which arrived by paste,
drop or another route, and keeps those spans correct through later edits. The memory write rules
once needed the record, because a quote from a pasted span never counted as your evidence. Memory
writes now cite events and quote nothing, so the web client labels only a paste or a drop from
`inputType`, and counts every other input as typed, undo, prediction and dictation included. The
findings below describe the earlier client that labelled an input `unknown` when it could not tell.
The page runs the span logic that the web client ships in `@heynixie/contract`, wired the way the
client's composer wires it, so it no longer reproduces those `unknown` labels.

## Question

Can a text box in the web client tell typed text from pasted text reliably, keep the spans right
when you edit around and inside a paste, and fail closed when it cannot tell? Does any keyboard path
on an Android phone insert pasted text that the client labels as typed?

## Setup

- Bun 1.4.2, `playwright-core` 1.61.0, with Chromium build 1228, Firefox build 1532 and WebKit build
  2311
- Android 16, Chrome 154.0.8037.126, Gboard 18.4.1.985164140

Run each command from the spike's directory. The browser run drives a textarea with real key presses
and a real clipboard copy and paste in Chromium, Firefox and WebKit. WebKit needs system libraries
that Playwright installs only on Ubuntu and Debian, so the run uses Playwright's own image, with the
repo mounted so the page can bundle the shipped span logic.

The device run serves the same page to a phone and appends each `beforeinput`, `input` and
composition event, with the spans after each `input`, to a log file:

```bash
bun device.ts <log_file>
adb reverse tcp:4263 tcp:4263
```

Open `http://localhost:4263/?case=<case_name>&copy=<copy_text>` in the phone's browser. The copy
button puts `<copy_text>` on the clipboard, so a paste or a clipboard suggestion inserts known text.
Before the voice case, tap the microphone button and allow Chrome's prompt once: Chrome on Android
lets a keyboard's voice typing reach a page only when the page's site holds microphone permission.
Drive the keyboard with `adb shell input tap`, `swipe` and `motionevent`, never
`adb shell input text`, which bypasses the keyboard.

- [page.ts](page.ts) runs in the page. It builds the pending input on `beforeinput`, applies it on
  `input` and clears it, as the composer does.
- [browser.ts](browser.ts) holds the desktop steps, and [device.ts](device.ts) the phone server.

## Answer

The client no longer applies the rules that this section calls the client's. On the desktop, all 3
browsers label a paste right and keep the spans right through every edit. On Android, 2 Gboard paths
insert pasted text as `insertText`, and the client labels it `typed`: the clipboard chip and
Gboard's own undo. The mapping of that run could not tell them from typing, and the client now
applies the rule in [the client fix](#the-client-fix). Gboard's voice typing inserts each spoken
sentence as one composition, and the voice typing run labelled the dictated words `typed`, which the
memory quote check of the time forbade. The client applies the same rule to a composition, as
[voice typing](#android-voice-typing) shows, and a dictation of one word still lands `typed`,
because the keyboard marks no dictation. After a change to the span logic, rerun the spike with the
commands in [Setup](#setup).

### Desktop browsers

Chromium, Firefox and WebKit printed the same spans:

```text
type, paste                    typed:"hello " pasted:"PASTED"
type after the paste           typed:"hello " pasted:"PASTED" typed:" world"
type inside the paste          typed:"hello " pasted:"PAS" typed:"x" pasted:"TED" typed:" world"
delete the pasted text         typed:"hello  world"
undo the delete                typed:"hello " unknown:"PASxTED" typed:" world"
insertText (as an IME would)   typed:"hello  café world"
paste over a selection         pasted:"PASTED" typed:"  café world"
inputTypes: insertText, insertFromPaste, deleteContentBackward, historyUndo
```

Firefox delivers Playwright's `insertText` as `insertCompositionText`, which the mapping also labels
`typed`.

- **Source:** it comes from `inputType`, not the `paste` event. One mapping covers paste, drop and
  autocorrect. Undo and redo arrive as `historyUndo` and `historyRedo`, which say nothing about
  where the restored text came from, so the mapping labels them `unknown`.
- **Failing closed:** every input type outside the typed list, apart from a drop, becomes `unknown`,
  so evidence under 0008 needs an affirmative `typed`.
- **Selection:** it pins each edit. Comparing the 2 strings alone is ambiguous next to repeated
  text, and each ambiguity can leave a pasted character labelled typed. Reading the selection and
  the direction of a delete on `beforeinput` resolves each one, and the contract package's unit
  tests cover the cases.

### Android, Gboard in Chrome

Gboard is the only keyboard on the test phone. Each case below shows the `inputType` and `data` of
every `input` event, and the spans after it. In these cases every event arrived with `isComposing`
false, and no composition event fired, so Gboard in Chrome sends each key, each suggestion and each
swiped word as one `insertText`. Voice typing composes instead, as
[voice typing](#android-voice-typing) shows.

```text
typing         insertText "H" "e" "l" "l" "o" " " ...  typed:"Hello there "
prediction     insertText "tomorrow "                  typed:"See you tomorrow "
autocorrect    insertText "h"                          typed:"I saw teh"
               deleteContentBackward                   typed:"I saw "
               insertText "the "                       typed:"I saw the "
swipe          insertText "works"                      typed:"Hi works"
long-press     insertFromPaste "pasted words"          typed:"See " pasted:"pasted words"
edit inside    insertText "x"                          typed:"See " pasted:"pasted" typed:"x" pasted:" words"
undo           deleteContentBackward                   typed:"See "
               insertText "pastedx words"              typed:"See pastedx words"
chip           insertText "chip test words"            typed:"chip test words"
```

The swipe traced the keys of "world", and Gboard read the path as "works"; the case tests the route,
not the recognizer.

- **Clipboard chip:** tapping Gboard's clipboard suggestion inserts the copied text as one
  `insertText`, the same event as a tapped prediction, so the mapping labels all 3 copied words
  `typed`.
- **Gboard's undo:** after a delete, Ctrl+Z through Gboard produced no `historyUndo` event. The
  deleted text came back as one `insertText`, so a deleted and restored paste comes back `typed`.
- **Selection fallback:** it never fired. Each insertion landed at the selection that `beforeinput`
  reported, autocorrect's included, because Gboard deletes the wrong word as its own edit first.

### The client fix

A rule that a single `insertText` of more than one word counts as `unknown` catches both bad cases
in the log, the chip with 3 words and the undo with 2. It demotes none of the typed cases except
one, because a prediction, an autocorrection and a swiped word each insert one word, with at most a
trailing space. The exception is the split of a run-together word, which
[the second Android run](#android-a-second-run) meets. The rule needs the event's `data` in the
pending input, which `beforeinput` carries.

The rule leaves one gap: a clipboard item of one word, or an undo that restores one word, still
lands `typed`.

### Android, a second run

A second run on the same phone, with Chrome 155.0.8059.79 and the same Gboard, tested the rule
itself. The page in the first run never passed the event's `data` to the span logic, so its chip row
shows the labels from before the rule. The page now passes it, logs the key events and the text
after each edit, and walks through the cases with `?guided`. The contract package's fixtures hold
each recorded sequence, and its tests replay them through the shipped logic.

```text
typing         insertText "T" "h" "e" " " ...       typed:"The blue kettle is warm"
completion     insertText "le " after "Kett"        typed:"Kettle warm "
prediction     insertText "luck " "with " "the "    typed:"Good luck with the "
tapped fix     deleteContentBackward [8, 11]        typed:"The kettis warm "
               insertText "le "                     typed:"The kettle is warm "
split          deleteContentBackward [4, 14]        typed:"The "
               insertText "garden gate "            typed:"The garden gate "
long-press     insertFromPaste                      pasted:"long-press test words"
chip           insertText "chip test words"         unknown:"chip test words"
```

- **Split of a run-together word:** typing "gardengate" made Gboard delete the word and insert
  "garden gate " as one `insertText` of 2 words. The multi-word rule labelled those typed words
  `unknown`, so a quote over them failed as not typed. This was the one path in the run that turned
  typed text `unknown`. The rule now counts such an insert as typed when it lands where the delete
  before it removed typed text, and holds the same characters apart from whitespace.
- **Key events:** Chrome fired a keydown with key code 229 before every Gboard insert, the chip's
  included, so key events tell no route apart.
- **A tapped fix:** tapping a misspelled word deleted the wrong letters at that word, then inserted
  the fix there, so the selection pinned it and the fix stayed typed.

A split that also changes a letter, such as "gardengste" to "garden gate", or a capital, stays
`unknown`.

### Android, voice typing

A third run on the same phone tested Gboard's voice typing, 3 times, once Chrome held microphone
permission for the page. Each run spoke one sentence into an empty text box. The page logged every
event, and [voice-capture.jsonl](voice-capture.jsonl) holds the log of all 3 runs. The words of
every run in the log and below are invented phrases, swapped in by hand with the same length for
each word; the event sequence, its timing and every selection are as captured.

```text
run 1   said "our silver kite drifts on Sunday"           typed:"Our silver kite drifts on Sunday"
run 2   said "planning to paint the workshop on Friday"   typed:"Planning to paint the workshop on Friday"
run 3   said "book the dentist about the cracked cap"     typed:"Book the dentist about the cracked cab"
```

Every run followed the same sequence:

1. A `compositionstart` fires before the first word.
2. Gboard sends one `insertCompositionText` for each word it recognizes. Its `data` holds the whole
   phrase so far, such as "Our silver kite", and the selection on `beforeinput` covers the phrase
   before it, so each event replaces the composition.
3. The last phrase arrives once more, then a `compositionend` fires.

No `insertText` and no `insertFromDictation` arrived, and Chrome fired a keydown with key code 229
before each update.

- **Label in the run:** the mapping of the run counted `insertCompositionText` as typed, and its
  multi-word rule covered only `insertText`, so all 3 sentences ended `typed`. Under the memory
  quote check of the time, dictated text never counted as evidence, so that label was wrong. Run 3
  shows the risk behind that rule: Gboard misheard the last word, which the log holds as the
  invented "cap" heard as "cab".
- **The client rule:** the client applies the multi-word rule to `insertCompositionText` as well,
  and the contract package's tests replay all 3 runs through the shipped span logic, which labels
  each sentence `unknown`. Gboard typing never composes on this phone, and the desktop composition
  case inserts one word, so the rule turns no recorded typed case `unknown`. A keyboard that types a
  whole phrase as one composition lands `unknown`, which fails closed.
- **The gap:** a dictation of one word, or a phrase cut after its first word, still lands `typed`.
  The events hold no field that marks dictation, so keyboard voice typing never reaches the
  `dictated` label; only a voice client of nixie's own can mark it.

### React Native

The Android run tested the web client in Chrome, not a React Native input. React Native's
`TextInput` has no paste event; its docs mention paste only in an iOS spacing option
([TextInput](https://reactnative.dev/docs/textinput)). The routes are:

- a native paste hook, such as `@mattermost/react-native-paste-input` 2.0.1, which needs the new
  architecture, or a small Expo module of nixie's own that catches the paste menu action
- a clipboard comparison through `expo-clipboard`, which on iOS shows the system's paste prompt
- a rule that labels every insertion longer than one character `unknown` unless a native paste hook
  named it

A native paste hook misses the clipboard chip, which inserts text as if it were typed, without the
paste menu. Swipe typing and suggestions insert whole words the same way. The safe default on native
is therefore the last rule: a multi-character insertion that no hook named counts as `unknown`, and
the cost is that a swiped or suggested word never serves as evidence.

## Untested

- Voice typing after typed text in the same box.
- Phrase suggestions of several words, which Gboard on the test phone never offered.
- An undo by touch alone; the run reached Gboard's undo through Ctrl+Z.
- Keyboards other than Gboard, and browsers on Android other than Chrome.
- A real drag and drop; the mapping labels `insertFromDrop` as `dropped`.
- Any React Native input on a device.
