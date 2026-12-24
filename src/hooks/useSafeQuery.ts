import { useEffect, useMemo, useRef } from 'react';
import { useQueries } from 'convex/react';
import type { DefaultFunctionArgs, FunctionReference } from 'convex/server';
import { logger } from '../utils/logger';

/**
 * useQuery that never throws during render.
 *
 * Convex's useQuery rethrows query errors at the call site, so one
 * failing subscription (transient auth-token refresh gap, a backend
 * hiccup in an auxiliary signal query) crashes the whole page into the
 * ErrorBoundary. The dashboard subscribes to ~10 queries, making it the
 * most exposed page: it intermittently showed "Oops, something went
 * wrong!" while sparser pages stayed fine, and retrying recovered until
 * the next transient failure.
 *
 * useQueries returns an Error instance instead of throwing. We map that
 * to `undefined` (the same value useQuery returns while loading), so
 * dashboard cards render their loading/empty states and recover on
 * their own when the subscription succeeds again.
 */
export function useSafeQuery<Args extends DefaultFunctionArgs, Ret>(
  query: FunctionReference<'query', 'public', Args, Ret>,
  args: Args | 'skip' = {} as Args
): Ret | undefined {
  const argsKey = args === 'skip' ? 'skip' : JSON.stringify(args);
  const queries = useMemo(
    (): Record<string, { query: typeof query; args: Args }> =>
      argsKey === 'skip'
        ? {}
        : { result: { query, args: JSON.parse(argsKey) as Args } },
    // query references are stable module-level constants; argsKey is the
    // serialized args, so this only changes when the args actually change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [argsKey]
  );
  const results = useQueries(queries as Parameters<typeof useQueries>[0]);
  const result = results.result as Ret | Error | undefined;

  const loggedErrorRef = useRef<string | null>(null);
  useEffect(() => {
    if (result instanceof Error && loggedErrorRef.current !== result.message) {
      loggedErrorRef.current = result.message;
      logger.error('[useSafeQuery] query failed, rendering empty state:', result);
    }
    if (!(result instanceof Error)) {
      loggedErrorRef.current = null;
    }
  }, [result]);

  return result instanceof Error ? undefined : result;
}
