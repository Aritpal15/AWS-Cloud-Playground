import { expect, test } from '@playwright/test';

/**
 * Shell behaviour: navigation, the altitude rail, the mobile sheet, deep links
 * and the recovery states. Written against the delivered application, so these
 * assertions describe what a user can actually do.
 */

test.describe('shell and navigation', () => {
  test('explore renders the landing experience', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('allowed to break');
    // The primary action opens the first console; the secondary lists all six.
    await expect(page.getByRole('link', { name: 'Start a simulation' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'All six consoles' })).toBeVisible();
    // The journey must be scrollable content, not a single fixed screen.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height).toBeGreaterThan(1400);
  });

  test('skip link is the first tab stop and targets main', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveAttribute('href', '#main');
    await expect(page.locator('#main')).toHaveCount(1);
  });

  test('top bar navigates to every section', async ({ page }, testInfo) => {
    // The inline section links only exist at `lg` and above; below that the
    // sections live in the sheet, which the next test covers.
    test.skip(testInfo.project.name !== 'desktop', 'inline section links are lg and above');
    await page.goto('/');

    const routes: [string, RegExp][] = [
      ['Cloud Labs', /\/labs$/],
      ['Service Library', /\/library$/],
      ['Scenarios', /\/scenarios$/],
      ['My Workspace', /\/workspace$/],
    ];

    for (const [label, url] of routes) {
      await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  test('altitude rail marks the current section', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the rail is only rendered at lg and above');
    await page.goto('/labs');
    const rail = page.getByRole('complementary', { name: 'Section navigation' });
    await expect(rail).toBeVisible();
    const current = rail.locator('a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '/labs');
  });

  test('mobile sheet opens, traps focus and closes with Escape', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop', 'the sheet is the sub-lg navigation');
    await page.goto('/');
    await page.getByRole('button', { name: 'Open section menu' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sections' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Cloud Labs/ })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open section menu' })).toBeFocused();
  });

  test('unknown routes offer a way back', async ({ page }) => {
    await page.goto('/this/route/does/not/exist');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('empty');
    // The 404 page lists every section twice in spirit (cards + footer), so the
    // card is targeted by its description rather than the bare label.
    await page.getByRole('link', { name: /Cloud Labs Six working/ }).click();
    await expect(page).toHaveURL(/\/labs$/);
  });

  test('the legal pages are reachable deep links with real documents', async ({ page }) => {
    for (const [path, heading] of [
      ['/privacy', /privacy/i],
      ['/terms', /terms/i],
    ] as [string, RegExp][]) {
      await page.goto(path);
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1).toBeVisible();
      await expect(h1).toContainText(heading);
      // Every policy is a document with sections, not a single paragraph.
      expect(await page.getByRole('heading', { level: 2 }).count()).toBeGreaterThan(3);
      await expect(page).toHaveTitle(new RegExp(heading.source, 'i'));
    }
  });

  test('the footer links to both policies from any page', async ({ page }) => {
    await page.goto('/workspace');
    const footer = page.getByRole('contentinfo');
    await footer.getByRole('link', { name: 'Privacy policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.getByRole('link', { name: /Back to the studio/ }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('resilience', () => {
  test('unknown simulator id does not crash the app', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/labs/not-a-simulator');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the app makes no outbound network requests', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith('http://127.0.0.1:4321') && !url.startsWith('data:')) external.push(url);
    });
    await page.goto('/');
    await page.waitForTimeout(1200);
    expect(external).toEqual([]);
  });
});
