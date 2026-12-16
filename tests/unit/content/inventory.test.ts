import { SERVICE_LIBRARY, allInterviewQuestions } from '@content/services';
import { CONCEPT_GLOSSARY } from '@content/concepts';

/**
 * Pins the size of the authored library. These numbers are asserted on purpose:
 * a change here means content was added or removed, which should be a deliberate
 * edit to this file rather than an accident.
 */
describe('content inventory', () => {
  it('reports the authored counts', () => {
    const keyConceptCount = SERVICE_LIBRARY.reduce(
      (total, entry) => total + entry.keyConcepts.length,
      0,
    );
    const mistakeCount = SERVICE_LIBRARY.reduce(
      (total, entry) => total + entry.commonMistakes.length,
      0,
    );

    expect(SERVICE_LIBRARY).toHaveLength(18);
    expect(CONCEPT_GLOSSARY).toHaveLength(24);
    expect(allInterviewQuestions()).toHaveLength(54);
    expect(keyConceptCount).toBe(143);
    expect(mistakeCount).toBe(72);
  });
});
