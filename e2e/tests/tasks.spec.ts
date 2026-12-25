// The Misc list in a real browser (#55): add two tasks with Enter, finish one, take it back,
// and find both after a reload. Then a project's task, by name in the add box (#61) and beside
// the week (#60). Every value is made up.

import { expect, type Page, test } from '@playwright/test';
import { signIn } from '../support/sign-in.ts';

test('tasks are added with Enter, ticked off and kept', async ({ page, context }) => {
  await signIn(context);
  await page.goto('/');
  // The app opens on the calendar, one tab away.
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Tasks' })
    .click();

  await test.step('two in a row, without leaving the box', async () => {
    const box = page.getByLabel('Add a task');
    await box.fill('Buy a notebook');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    await box.fill('Oil the bike');
    await box.press('Enter');
    await expect(rows(page)).toHaveText(['Buy a notebookT-1', 'Oil the bikeT-2']);
  });

  await test.step('tick, undo, tick again', async () => {
    const tick = page.getByRole('checkbox', { name: 'Buy a notebook' });
    await answered(page, () => tick.click());
    await expect(tick).toBeChecked();
    await answered(page, () => page.getByRole('button', { name: 'Undo' }).click());
    await expect(tick).not.toBeChecked();
    // Reload only once the server has this one.
    await answered(page, () => tick.click());
  });

  await test.step('reload: both are there, the finished one still in its place', async () => {
    await page.reload();
    await expect(rows(page)).toHaveText(['Buy a notebookT-1', 'Oil the bikeT-2']);
    await expect(page.getByRole('checkbox', { name: 'Buy a notebook' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Oil the bike' })).not.toBeChecked();
  });
});

test('a task is added to a project by name, and stands beside the week', async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/projects/new');
  await page.getByLabel('Name').fill('Pottery');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Pottery' })).toBeVisible();

  await test.step('chips show what was read, and the task goes to the project', async () => {
    await page.goto('/tasks');
    await expect(page.getByRole('link', { name: /Pottery/ })).toBeVisible();
    await page.keyboard.press('n');
    await page.keyboard.type('Fire the kiln @pot ~2h');
    await expect(page.getByRole('button', { name: /^Remove Pottery/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove 2h/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Added to Pottery: Fire the kiln')).toBeVisible();
  });

  await test.step('beside the week, until ] hides it', async () => {
    await page.goto('/');
    const panel = page.getByRole('complementary', { name: 'Tasks' });
    await expect(panel.getByRole('list', { name: 'Pottery' })).toContainText('Fire the kiln');
    await page.keyboard.press(']');
    await expect(panel).toBeHidden();
  });
});

const rows = (page: Page) => page.getByRole('list', { name: 'Misc' }).getByRole('listitem');

/** Does something that changes a task, and waits until the server has answered it. */
async function answered(page: Page, change: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await change();
  expect((await answer).ok()).toBe(true);
}
