/**
 * Validation helpers shared by every module that reads untrusted input:
 * persisted state, URL params, form fields and scenario answers.
 *
 * zod is the single schema library. Nothing else validates shapes.
 */
import { z } from 'zod';

/** Parse or fall back. Never throws. Used for anything read from storage. */
export function parseOrDefault<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : fallback;
}

/** Parse or `null`. Used where "no data" and "invalid data" both mean reset. */
export function parseOrNull<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

export function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** Clamp a numeric input coming from a form field. */
export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export const isoDateSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'Expected an ISO date' });

export const idSchema = z.string().min(1).max(128);
export const nameSchema = z.string().trim().min(1).max(64);

/** Resource tags: the shape AWS expects, and the only free-text we persist. */
export const tagSchema = z.object({
  key: z.string().trim().min(1).max(128),
  value: z.string().trim().max(256),
});
export type Tag = z.infer<typeof tagSchema>;

export const portSchema = z.number().int().min(0).max(65535);

/** Strip control characters from user text before it is rendered anywhere. */
export function sanitiseText(value: string): string {
  // eslint-disable-next-line no-control-regex -- intentional: removing control characters
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}
