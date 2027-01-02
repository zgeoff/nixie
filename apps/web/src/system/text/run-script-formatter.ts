import { format } from 'prettier/standalone';
import { match } from 'ts-pattern';

export type ScriptLanguage = 'javascript' | 'html' | 'css' | 'json';

// Format a display copy. Only HTML files also format their style and script blocks.
export async function runScriptFormatter(
  text: string,
  columns: number,
  language: ScriptLanguage,
): Promise<string> {
  const plugins = await match(language)
    .with('html', () =>
      Promise.all([
        import('prettier/plugins/html'),
        import('prettier/plugins/postcss'),
        import('prettier/plugins/babel'),
        import('prettier/plugins/estree'),
      ]),
    )
    .with('css', async () => [await import('prettier/plugins/postcss')])
    .with('javascript', 'json', () =>
      Promise.all([import('prettier/plugins/babel'), import('prettier/plugins/estree')]),
    )
    .exhaustive();

  const formatted = await format(text, {
    parser: language === 'javascript' ? 'babel' : language,
    plugins,
    printWidth: columns,
    singleQuote: true,
    embeddedLanguageFormatting: language === 'html' ? 'auto' : 'off',
  });

  return formatted.trimEnd();
}
