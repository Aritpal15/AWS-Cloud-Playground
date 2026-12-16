import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SCENARIOS } from '@modules/scenarios/data';
import ScenariosPage from '@modules/scenarios/ScenariosPage';
import ScenarioRunPage from '@modules/scenarios/ScenarioRunPage';

/**
 * The two scenario routes.
 *
 * These render the real pages against the real scenario library, so a broken
 * route, a filter that reads the wrong parameter or a result panel that never
 * appears fails here instead of in a browser.
 */

function renderLedger(entry = '/scenarios'): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/scenarios" element={<ScenariosPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('ScenariosPage', () => {
  it('lists every scenario with its symptom and attempt state', () => {
    renderLedger();

    const list = screen.getByRole('list', { name: 'Scenario cases' });
    const rows = within(list).getAllByRole('link');
    expect(rows).toHaveLength(SCENARIOS.length);

    const first = SCENARIOS[0];
    expect(first).toBeDefined();
    expect(screen.getByText(first?.title ?? '')).toBeInTheDocument();
    expect(screen.getByText(first?.brief ?? '')).toBeInTheDocument();
    expect(screen.getAllByText('Not attempted').length).toBe(SCENARIOS.length);
    expect(screen.getByText(`${SCENARIOS.length} scenarios, 0 attempted`)).toBeInTheDocument();
  });

  it('reads the area filter from the address bar and describes the filtered set', () => {
    renderLedger('/scenarios?area=storage');

    const storageScenarios = SCENARIOS.filter((scenario) => scenario.area === 'storage');
    expect(storageScenarios.length).toBeGreaterThan(0);

    const list = screen.queryByRole('list', { name: 'Scenario cases' });
    expect(list).not.toBeNull();
    expect(within(list as HTMLElement).getAllByRole('link')).toHaveLength(storageScenarios.length);
    expect(screen.getByText(/Storage\./)).toBeInTheDocument();
  });

  it('offers an honest empty state when no scenario matches both filters', async () => {
    renderLedger('/scenarios?area=load-balancing&difficulty=foundation');

    expect(screen.getByText(/No foundation scenario in Load balancing/)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear filters' });
    await userEvent.click(clear);
    expect(screen.queryByText(/No foundation scenario in Load balancing/)).toBeNull();
  });

  it('clears the filters through the address bar', async () => {
    renderLedger('/scenarios?area=security');

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText(`${SCENARIOS.length} scenarios, 0 attempted`)).toBeInTheDocument();
  });
});

describe('ScenarioRunPage', () => {
  function renderRun(scenarioId: string): ReturnType<typeof render> {
    return render(
      <MemoryRouter initialEntries={[`/scenarios/${scenarioId}`]}>
        <Routes>
          <Route path="/scenarios/:scenarioId" element={<ScenarioRunPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('renders the brief, the objectives and a live evaluation from a cold load', () => {
    const scenario = SCENARIOS[0];
    expect(scenario).toBeDefined();
    renderRun(scenario?.id ?? '');

    expect(screen.getByRole('heading', { level: 1, name: scenario?.title })).toBeInTheDocument();
    expect(screen.getByText(scenario?.brief ?? '')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live evaluation' })).toBeInTheDocument();
    expect(screen.getByText('Score')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check my work' })).toBeInTheDocument();
    // The starting state must read as not passed, in words as well as colour.
    expect(screen.getAllByText('Not yet').length).toBeGreaterThan(0);
  });

  it('reveals hints one at a time', async () => {
    const scenario = SCENARIOS[0];
    renderRun(scenario?.id ?? '');

    expect(screen.getByText(`0 of ${scenario?.hints.length}`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show a hint' }));
    expect(screen.getByText(scenario?.hints[0] ?? '')).toBeInTheDocument();
    expect(screen.getByText(`1 of ${scenario?.hints.length}`)).toBeInTheDocument();
  });

  it('records a result and offers the next steps', async () => {
    const scenario = SCENARIOS[0];
    renderRun(scenario?.id ?? '');

    const finish = screen.getByRole('button', { name: /Finish and record/ });
    await userEvent.click(finish);

    expect(screen.getByText('Recorded')).toBeInTheDocument();
    expect(screen.getAllByText(/^What was (right|not)$/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Read the service entry/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the .* console/ })).toBeInTheDocument();
  });

  it('explains an unknown scenario id instead of rendering a broken runner', () => {
    renderRun('a-scenario-that-does-not-exist');

    expect(
      screen.getByRole('heading', { level: 1, name: 'This scenario is not in the ledger' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open the scenario ledger/ })).toBeInTheDocument();
  });
});
