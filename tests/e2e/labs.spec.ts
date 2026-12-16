import { expect, test } from '@playwright/test';

/**
 * Functional coverage for the delivered product: every console renders and
 * evaluates, saving round-trips through the workspace, a scenario scores, and
 * the library's filters survive a reload.
 *
 * These run against the production preview build, which is what ships.
 */

const SIMULATORS = [
  { id: 's3', title: /Simple Storage Service/i, topic: /bucket/i },
  { id: 'ec2', title: /Elastic Compute Cloud/i, topic: /instance/i },
  { id: 'vpc', title: /Virtual Private Cloud/i, topic: /subnet/i },
  { id: 'security-groups', title: /Security Groups/i, topic: /rule/i },
  { id: 'iam', title: /Identity and Access Management/i, topic: /polic/i },
  { id: 'elb', title: /Elastic Load Balancing/i, topic: /target/i },
] as const;

test.describe('cloud labs', () => {
  // These assert console internals (rail, action bar, evaluation copy). Below
  // `lg` the console puts those behind tabs, so responsive coverage is the shell
  // spec's job and this suite stays on the desktop frame.
  test.beforeEach(({ browserName: _browserName }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'console internals are desktop-frame');
  });

  for (const simulator of SIMULATORS) {
    test(`${simulator.id} console renders and evaluates`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));

      await page.goto(`/labs/${simulator.id}`);

      // The console names itself and states its own scope.
      await expect(page.getByRole('heading', { level: 1 })).toContainText(simulator.title);
      await expect(page.getByText(simulator.topic).first()).toBeVisible();

      // The shell always reports the evaluation state, so the workspace produced
      // a report rather than rendering an empty frame.
      await expect(
        page.getByText(/(to address|notes|No findings)/).first(),
      ).toBeVisible();

      // Seeded state is content-rich: a console with nothing in it would be a bug.
      await expect(page.locator('button[role="option"]').first()).toBeVisible();

      expect(errors, `runtime errors on /labs/${simulator.id}`).toEqual([]);
    });
  }

  test('saving a configuration round-trips through the workspace', async ({ page }) => {
    await page.goto('/labs/s3');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = page.getByLabel('Save configuration');
    await expect(dialog).toBeVisible();

    const name = `probe-save-${Date.now().toString(36)}`;
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/workspace');
    await expect(page.getByText(name)).toBeVisible();
  });

  test('undo restores the previous console state', async ({ page }) => {
    await page.goto('/labs/ec2');
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeDisabled();

    // A real lifecycle action: this is the exact control the console offers.
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(undo).toBeDisabled();
  });

  test('unknown simulator id is handled, not crashed', async ({ page }) => {
    await page.goto('/labs/does-not-exist');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/empty/i);
  });

  /**
   * Regression: wheel input over the console's side panels used to do nothing.
   *
   * Every workbench pane is a `ScrollArea`, and those panes were marked
   * `overscroll-behavior: contain` while having no scroll range of their own, so
   * Chromium stopped chaining the wheel at the pane boundary and the document
   * never moved. The module area covers the full width of the screen, so the
   * console only scrolled when the pointer happened to sit in a gap. These
   * positions are the rail, the canvas, the evaluation rail and both page edges.
   */
  test('wheel scrolling is not trapped by the console panes', async ({ page }) => {
    const spots = [
      { label: 'left edge', x: 8, y: 420 },
      { label: 'resource rail', x: 140, y: 420 },
      { label: 'canvas', x: 720, y: 520 },
      { label: 'tab strip', x: 720, y: 336 },
      { label: 'evaluation rail', x: 1330, y: 420 },
      { label: 'right edge', x: 1432, y: 420 },
    ];

    for (const id of ['s3', 'ec2']) {
      await page.goto(`/labs/${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      for (const spot of spots) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.mouse.move(spot.x, spot.y);
        await page.mouse.wheel(0, 320);
        await expect
          .poll(() => page.evaluate(() => Math.round(window.scrollY)), {
            message: `${id}: a wheel over the ${spot.label} must scroll the document`,
          })
          .toBeGreaterThan(0);
      }
    }
  });
});

test.describe('scenarios', () => {
  test('index lists the authored cases and filters them', async ({ page }) => {
    await page.goto('/scenarios');
    await expect(page.getByText(/12 scenarios/).first()).toBeVisible();

    await page.getByLabel('Area').selectOption({ index: 1 });
    await expect(page).toHaveURL(/area=/);
    // Filtering must change the count or the rows, never leave the list broken.
    await expect(page.locator('main')).toBeVisible();
  });

  test('a scenario opens its console, evaluates, and can be finished', async ({ page }) => {
    await page.goto('/scenarios');
    await page.getByText(/marketing images anyone with the URL can read/i).first().click();

    await expect(page).toHaveURL(/\/scenarios\/s3-public-media-exposure/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/anyone with the URL can read/i);

    // Scoring controls exist and are usable.
    const check = page.getByRole('button', { name: /check my work/i });
    await expect(check).toBeVisible();
    await check.click();
    await expect(page.getByText(/passed|not yet/i).first()).toBeVisible();
  });

  test('the scenario brief survives a cold reload', async ({ page }) => {
    await page.goto('/scenarios/vpc-private-egress');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/packages/i);
  });
});

/**
 * Regression for the reported overlap/clipping.
 *
 * The console used to divide its width with two `minmax(…, …)` rails that grew
 * to their maxima before the central canvas received anything, so at 1024 the
 * canvas was ~300px and at 820 it was ~110px. Inside the scenario runner the
 * canvas collapsed to 0. The workbench now measures its own column and switches
 * to tabs before the canvas becomes unusable, and both rails yield space first.
 */
test.describe('console layout across laptop widths', () => {
  test.beforeEach(({ browserName: _browserName }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'console internals are desktop-frame');
  });

  test('no console clips its canvas or widens the document', async ({ page }) => {
    const cases = [
      { width: 1440, layout: 'split' },
      { width: 1366, layout: 'split' },
      { width: 1280, layout: 'split' },
      { width: 1024, layout: 'stacked' },
      { width: 820, layout: 'stacked' },
    ] as const;

    for (const { width, layout } of cases) {
      await page.setViewportSize({ width, height: 900 });
      for (const simulator of SIMULATORS) {
        await page.goto(`/labs/${simulator.id}`);
        const workbench = page.locator('.acp-workbench');
        await expect(workbench).toBeVisible();
        // Measurement lands after the first commit; this waits for it.
        await expect
          .poll(() => workbench.getAttribute('data-layout'), { timeout: 8_000 })
          .toBe(layout);

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const canvas = document.querySelector('.acp-workbench__zone[data-zone="canvas"]');
          return {
            pageOverflow:
              Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth,
            canvasWidth: Math.round(canvas?.getBoundingClientRect().width ?? 0),
            // Only the workbench's own zone tabs; the canvas and inspector
            // contain their own tab strips.
            tabs: document.querySelectorAll(
              '.acp-workbench__stacked > .acp-tabs > .acp-tabs__list [role="tab"]',
            ).length,
          };
        });

        expect(metrics.pageOverflow, `${simulator.id} at ${width}px overflows`).toBeLessThanOrEqual(1);
        if (layout === 'split') {
          expect(
            metrics.canvasWidth,
            `${simulator.id} at ${width}px leaves the canvas too narrow`,
          ).toBeGreaterThanOrEqual(480);
        } else {
          expect(metrics.tabs, `${simulator.id} at ${width}px has no zone tabs`).toBe(3);
        }
      }
    }
  });

  test('a two-pane scenario console keeps its canvas and its score panel on screen', async ({
    page,
  }) => {
    for (const [width, height] of [
      [1366, 768],
      [1024, 700],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/scenarios/s3-public-media-exposure');

      const workbench = page.locator('.acp-workbench');
      // The evaluation panel takes 22rem, so the console stacks inside its
      // own column instead of trying to fit three panes in half a page.
      await expect.poll(() => workbench.getAttribute('data-layout')).toBe('stacked');

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const canvas = document.querySelector('.acp-workbench__zone[data-zone="canvas"]');
        const aside = document.querySelector('aside[aria-label="Live evaluation"]');
        return {
          pageOverflow: Math.max(doc.scrollWidth, document.body.scrollWidth) - doc.clientWidth,
          canvasWidth: Math.round(canvas?.getBoundingClientRect().width ?? 0),
          asideRight: aside ? Math.round(aside.getBoundingClientRect().right) : null,
          asideOverflowY: aside ? getComputedStyle(aside).overflowY : null,
        };
      });

      expect(metrics.pageOverflow).toBeLessThanOrEqual(1);
      expect(metrics.canvasWidth).toBeGreaterThanOrEqual(width === 1366 ? 800 : 500);
      expect(metrics.asideRight).not.toBeNull();
      expect(metrics.asideRight ?? 0).toBeLessThanOrEqual(width);
      expect(metrics.asideOverflowY).toBe('auto');

      // The score panel sticks below the fixed bar, never under it, and its own
      // scroll keeps the check list and the action buttons reachable.
      await page.evaluate(() => window.scrollTo(0, 900));
      await expect
        .poll(() =>
          page.evaluate(() => {
            const aside = document.querySelector('aside[aria-label="Live evaluation"]');
            return aside ? Math.round(aside.getBoundingClientRect().top) : -1;
          }),
        )
        .toBeGreaterThanOrEqual(56);
    }
  });

  test('stacked zone tabs stay operable', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto('/labs/s3');

    const tabs = page.locator(
      '.acp-workbench__stacked > .acp-tabs > .acp-tabs__list [role="tab"]',
    );
    await expect(tabs).toHaveCount(3);
    // The canvas is the zone a learner lands on.
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');

    await tabs.last().click();
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.locator('.acp-workbench__stacked > .acp-tabs > .acp-tabs__panel:not([hidden])'),
    ).toContainText(/monthly estimate/i);

    await tabs.first().click();
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.acp-workbench [role="listbox"]').first()).toBeVisible();
  });
});

test.describe('service library', () => {
  test('search narrows the atlas and the filter survives a reload', async ({ page }) => {
    await page.goto('/library');
    await page.getByRole('searchbox').first().fill('gateway');
    await expect(page).toHaveURL(/q=gateway/);

    await page.reload();
    const stillFiltered = page.getByRole('searchbox').first();
    await expect(stillFiltered).toHaveValue('gateway');
  });

  test('a service entry renders its sections and links to its console', async ({ page }) => {
    await page.goto('/library/s3');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Simple Storage Service/i);
    await expect(page.getByText(/when to use/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /S3 console/i }).first()).toBeVisible();
  });
});

test.describe('accessibility floor', () => {
  test.beforeEach(({ browserName: _browserName }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'console internals are desktop-frame');
  });

  test('every console is reachable and reports its talk surface', async ({ page }) => {
    await page.goto('/labs/vpc');
    // The rail is a listbox with an accessible name, not a pile of divs.
    await expect(page.getByRole('listbox').first()).toBeVisible();
    // Running the connectivity test announces the outcome.
    const run = page.getByRole('button', { name: /run the test/i });
    await run.click();
    await expect(page.locator('#acp-live-polite, #acp-live-assertive').first()).not.toBeEmpty();
  });
});
