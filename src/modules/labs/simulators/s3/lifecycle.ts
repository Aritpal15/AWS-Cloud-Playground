/**
 * Lifecycle-rule validation.
 *
 * S3 rejects rule configurations, it does not silently round them: a transition
 * to Standard-IA at 10 days is an error, because the class has a 30-day minimum
 * storage duration. The simulator enforces the same rules and reports each one
 * as a numbered check so the rejection is never a mystery.
 */
import type { LifecycleRule } from './types';
import type { TraceResult, TraceStep } from '@simulation/types';
import { STORAGE_CLASSES } from './cost';

export type LifecycleIssueField = 'name' | 'transition' | 'expiration' | 'noncurrent';

export interface LifecycleIssue {
  readonly field: LifecycleIssueField;
  readonly message: string;
}

/** The last day a rule acts on, used to keep expiration after every transition. */
export function lastTransitionDay(rule: LifecycleRule): number {
  return rule.transitions.reduce((latest, transition) => Math.max(latest, transition.afterDays), 0);
}

/** Every reason a rule is not a rule S3 would accept. Empty means valid. */
export function validateLifecycleRule(rule: LifecycleRule): LifecycleIssue[] {
  const issues: LifecycleIssue[] = [];

  if (rule.name.trim().length === 0) {
    issues.push({ field: 'name', message: 'A lifecycle rule needs a name' });
  }

  const hasAction =
    rule.transitions.length > 0 ||
    rule.expirationDays !== null ||
    rule.noncurrentExpirationDays !== null;
  if (!hasAction) {
    issues.push({
      field: 'name',
      message:
        'A rule needs at least one action: a transition, an expiration or a noncurrent-version expiration',
    });
  }

  let previousDay = 0;
  for (const transition of rule.transitions) {
    const spec = STORAGE_CLASSES[transition.storageClass];
    if (transition.storageClass === 'STANDARD') {
      issues.push({
        field: 'transition',
        message: 'S3 cannot transition objects back to S3 Standard',
      });
    }
    if (transition.afterDays < 1) {
      issues.push({
        field: 'transition',
        message: `A transition to ${spec.label} needs a day count of at least 1`,
      });
    }
    if (transition.afterDays < spec.minStorageDays) {
      issues.push({
        field: 'transition',
        message: `A transition to ${spec.label} must wait at least ${spec.minStorageDays} days after the object was created`,
      });
    }
    if (transition.afterDays <= previousDay) {
      issues.push({
        field: 'transition',
        message: 'Transitions must be listed in increasing day order',
      });
    }
    previousDay = Math.max(previousDay, transition.afterDays);
  }

  if (rule.expirationDays !== null) {
    const lastDay = lastTransitionDay(rule);
    if (rule.expirationDays < 1) {
      issues.push({ field: 'expiration', message: 'Expiration needs a day count of at least 1' });
    } else if (rule.expirationDays < lastDay) {
      issues.push({
        field: 'expiration',
        message: `Expiration (${rule.expirationDays} days) must come after the last transition (${lastDay} days)`,
      });
    }
  }

  if (rule.noncurrentExpirationDays !== null && rule.noncurrentExpirationDays < 1) {
    issues.push({
      field: 'noncurrent',
      message: 'Noncurrent-version expiration needs a day count of at least 1',
    });
  }

  return issues;
}

export function isLifecycleRuleValid(rule: LifecycleRule): boolean {
  return validateLifecycleRule(rule).length === 0;
}

/** A trace of every rule check, for the rejection panel in the workspace. */
export function lifecycleValidationTrace(rule: LifecycleRule): TraceResult {
  const steps: TraceStep[] = [];
  let stepNumber = 0;
  const step = (verdict: TraceStep['verdict'], source: string, detail: string): void => {
    stepNumber += 1;
    steps.push({ step: stepNumber, verdict, source, detail });
  };

  step(
    rule.name.trim().length > 0 ? 'allow' : 'deny',
    'Rule name',
    rule.name.trim().length > 0 ? `Rule "${rule.name}" has a name` : 'The rule has no name',
  );

  step('allow', 'Filter', rule.prefix ? `Applies to objects under "${rule.prefix}"` : 'Applies to the whole bucket');

  if (rule.transitions.length === 0) {
    step('skip', 'Transitions', 'No transitions configured');
  }
  for (const transition of rule.transitions) {
    const spec = STORAGE_CLASSES[transition.storageClass];
    step(
      transition.afterDays >= spec.minStorageDays ? 'allow' : 'deny',
      `Transition to ${spec.label}`,
      transition.afterDays >= spec.minStorageDays
        ? `${transition.afterDays} days clears the ${spec.minStorageDays}-day minimum`
        : `${transition.afterDays} days is before the ${spec.minStorageDays}-day minimum for ${spec.label}`,
    );
  }

  if (rule.expirationDays === null) {
    step('skip', 'Expiration', 'No expiration configured');
  } else {
    const lastDay = lastTransitionDay(rule);
    step(
      rule.expirationDays >= lastDay ? 'allow' : 'deny',
      'Expiration',
      rule.expirationDays >= lastDay
        ? `Expiration at ${rule.expirationDays} days comes after the last transition at ${lastDay} days`
        : `Expiration at ${rule.expirationDays} days is before the last transition at ${lastDay} days`,
    );
  }

  step(
    rule.noncurrentExpirationDays === null || rule.noncurrentExpirationDays >= 1 ? 'allow' : 'deny',
    'Noncurrent versions',
    rule.noncurrentExpirationDays === null
      ? 'Noncurrent versions are kept forever'
      : `Noncurrent versions expire after ${rule.noncurrentExpirationDays} days`,
  );

  const issues = validateLifecycleRule(rule);
  const outcome = issues.length === 0 ? 'allow' : 'deny';
  return {
    outcome,
    summary:
      issues.length === 0
        ? 'S3 would accept this lifecycle rule'
        : `S3 would reject this rule: ${issues[0]?.message ?? 'invalid configuration'}`,
    steps,
  };
}
