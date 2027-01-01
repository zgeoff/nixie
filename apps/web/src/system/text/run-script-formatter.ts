import babel from 'prettier/plugins/babel';
import estree from 'prettier/plugins/estree';
import { format } from 'prettier/standalone';

// Format a display copy and leave any embedded source strings as written.
export async function runScriptFormatter(text: string, columns: number): Promise<string> {
  const formatted = await format(text, {
    parser: 'babel',
    plugins: [babel, estree],
    printWidth: columns,
    singleQuote: true,
    embeddedLanguageFormatting: 'off',
  });

  return formatted.trimEnd();
}
