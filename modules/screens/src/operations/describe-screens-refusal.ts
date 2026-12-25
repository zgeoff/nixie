import { match } from 'ts-pattern';
import type { ScreensRefusal } from './constants.ts';

// What a refusal says, with the way past it where there is one.
export function describeScreensRefusal(refusal: ScreensRefusal): string {
  return match(refusal)
    .with({ kind: 'no-screen' }, () => 'There is no such screen. Pick one from the list.')
    .with({ kind: 'screen-off' }, () => 'The screen is off. Only somebody at it can switch it on.')
    .with({ kind: 'offline' }, () => 'The screen is offline. Try again once it is back.')
    .with(
      { kind: 'images-off' },
      () => 'This nixie keeps no images. Draw the preview without save.',
    )
    .with({ kind: 'no-picture' }, (it) => `The file ${it.fileID} is no picture that you can open.`)
    .with({ kind: 'bad-grid' }, (it) => it.reason)
    .with({ kind: 'no-region' }, (it) =>
      it.regions.length === 0
        ? 'The screen has no layout. Set one first.'
        : `The layout has no such region. It has ${it.regions.join(', ')}.`,
    )
    .with({ kind: 'no-layout' }, () => 'The screen has no layout to keep.')
    .with({ kind: 'signed-in' }, () => 'The screen is still signed in. Sign it out first.')
    .with({ kind: 'missing' }, () => 'It is not there, or it was forgotten.')
    .with({ kind: 'no-instance' }, () => 'There is no such instance of a published widget.')
    .with({ kind: 'retired' }, () => 'It is retired. Restore it first.')
    .with(
      { kind: 'has-secret' },
      (it) => `An address at ${it.site} holds a secret, so no page may fetch it.`,
    )
    .with(
      { kind: 'private-site' },
      (it) =>
        `A page can't fetch from ${it.site}, because it may read only sites on the internet. Take the source out of the manifest.`,
    )
    .with(
      { kind: 'stale' },
      (it) => `It has changed since. Its newest revision is ${String(it.revision)}.`,
    )
    .with({ kind: 'name-taken' }, (it) => `The name ${it.name} is taken.`)
    .with({ kind: 'bad-widget' }, (it) => it.problems.join('\n'))
    .with({ kind: 'invalid-path' }, (it) => `The path ${it.path} leaves the widget.`)
    .with({ kind: 'no-file' }, (it) => `The widget has no file at ${it.path}.`)
    .with({ kind: 'path-taken' }, (it) => `A file or a folder has the path ${it.path} already.`)
    .with(
      { kind: 'no-match' },
      (it) => `The text to replace is not in ${it.path} exactly once. Read the file again.`,
    )
    .with({ kind: 'no-original' }, (it) => `The file ${it.fileID} is none that you can open.`)
    .with({ kind: 'too-large' }, (it) => describeLimit(it.limit))
    .with({ kind: 'not-published' }, () => 'The widget has no published revision yet.')
    .with({ kind: 'inputs-do-not-fit' }, (it) =>
      it.instances
        .flatMap((instance) => instance.problems.map((problem) => `${instance.name}: ${problem}`))
        .join('\n'),
    )
    .with(
      { kind: 'in-use' },
      () =>
        'It is still in use. Take each instance off its screens and out of its saved layouts, then retire it, before you retire or forget the widget.',
    )
    .with({ kind: 'list-changed' }, () => 'The widget changed since you looked. Look again.')
    .with({ kind: 'not-shown-now' }, () => 'The screen shows something else by now.')
    .with({ kind: 'too-many' }, () => 'The page sent too many events.')
    .with(
      { kind: 'not-exact' },
      () => 'Give the npm name of a package and one exact version, such as chart.js and 4.4.6.',
    )
    .with({ kind: 'no-renderer' }, () => 'This nixie has no renderer, so it takes no package.')
    .with({ kind: 'already-added' }, () => 'nixie has that package already.')
    .with({ kind: 'too-big' }, () => 'The package is over 5 MiB unpacked.')
    .with(
      { kind: 'bad-package' },
      (it) => `nixie took nothing of the package, because ${it.reason}.`,
    )
    .with(
      { kind: 'registry-unavailable' },
      () => 'The registry gave no answer that nixie can use. Try again later.',
    )
    .with({ kind: 'not-declared' }, (it) => it.problems.join('\n'))
    .exhaustive();
}

function describeLimit(limit: 'file' | 'project' | 'total'): string {
  return match(limit)
    .with('file', () => 'The file would be too large.')
    .with('project', () => 'The revisions of this widget would take more room than one may.')
    .with('total', () => 'The widgets would take more room than nixie keeps for them.')
    .exhaustive();
}
