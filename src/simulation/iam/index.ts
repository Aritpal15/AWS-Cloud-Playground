/**
 * The IAM engine — pure TypeScript, no DOM, no React.
 *
 * ```ts
 * import { parsePolicy, evaluateRequest, renderPolicy } from '@simulation/iam';
 * ```
 *
 * - `policy`      parse a policy document into a typed model with clear errors
 * - `matching`    `*` / `?` wildcards, case-insensitive actions, ARNs, resources
 * - `conditions`  the condition operators the library teaches
 * - `evaluate`    explicit-deny precedence, boundary/session/SCP intersection
 * - `generator`   render the model back to pretty JSON for the document panel
 */

export * from './policy';
export * from './matching';
export * from './conditions';
export * from './evaluate';
export * from './generator';
