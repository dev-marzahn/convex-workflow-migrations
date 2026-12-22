// PATCHES: vendored from @convex-dev/workflow 0.5.1 src/shared.ts.
// Changes are marked "PATCHES:". See VENDORED.md.
import { ConvexError } from "convex/values";
import type { RunResult } from "./types.js";
import { checkForOversizedResult } from "./oversizedValues.js";

export const MAX_JOURNAL_SIZE = 8 << 20;

export function failedResult(
  error: unknown,
): Extract<RunResult, { kind: "failed" }> {
  return checkForOversizedResult({
    kind: "failed",
    error: formatErrorWithStack(error),
    ...(error instanceof ConvexError ? { errorData: error.data ?? null } : {}),
  });
}

export function formatErrorWithStack(error: unknown): string {
  if (error instanceof Error) {
    return error.toString() + (error.stack ? "\n" + error.stack : "");
  }
  return String(error);
}
