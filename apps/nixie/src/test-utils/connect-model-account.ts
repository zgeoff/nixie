import type { openBrowserPage } from './open-browser-page.ts';

interface ModelAccountPlan {
  // the provider as its page names it, such as Google Gemini
  readonly provider: string;
  readonly name: string;
  readonly key: string;

  // the uses to tick, such as live speech
  readonly uses: readonly string[];
  readonly model: { readonly label: string; readonly value: string };
}

// Connects an account on the Model providers page that is open, through the steps of its dialog.
export async function connectModelAccount(
  page: Pick<
    Awaited<ReturnType<typeof openBrowserPage>>,
    'clickButton' | 'updateOption' | 'view' | 'waitForSelector' | 'waitForText' | 'writeField'
  >,
  plan: ModelAccountPlan,
): Promise<void> {
  const submit = 'dialog[open] button[type=submit]:enabled';

  await page.waitForText('Providers');
  await page.clickButton('Connect');
  await page.waitForSelector('dialog[open][aria-label="Connect an account"]');
  await page.clickButton(plan.provider);
  await page.waitForSelector('dialog[open] input[type=password]');
  await page.writeField('dialog[open] form input', plan.name);
  await page.writeField('dialog[open] input[type=password]', plan.key);
  await page.waitForSelector(submit);
  await page.view.click(submit);
  await page.waitForSelector(`dialog[open][aria-label="Set up ${plan.name}"]`);

  for (const use of plan.uses) {
    await page.view.evaluate(
      `[...document.querySelectorAll('dialog[open] label')].find((label) => label.textContent.startsWith(${JSON.stringify(`Allow ${use}`)})).click()`,
    );
  }

  const field = await page.view.evaluate<string>(
    `[...document.querySelectorAll('dialog[open] label')].find((label) => label.textContent === ${JSON.stringify(plan.model.label)}).htmlFor`,
  );

  await page.updateOption(`[id="${field}"]`, plan.model.value);
  await page.waitForSelector(submit);
  await page.view.click(submit);
  await page.waitForSelector('body:not(:has(dialog[open]))');
  await page.waitForText(`${plan.name} is connected.`);
}
