/**
 * The authored AWS content: the service library and the concepts glossary.
 *
 * `src/modules/services` and the simulator workspaces import from here rather
 * than from the individual entries, so file layout stays an implementation
 * detail. Every entry is validated by `tests/unit/content`.
 */
export * from './types';
export * from './services';
export * from './concepts';
