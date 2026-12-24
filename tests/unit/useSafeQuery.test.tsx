import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSafeQuery } from '../../src/hooks/useSafeQuery';
import { qRef } from '../../src/utils/convexRefs/base';

const useQueriesMock = vi.fn();

vi.mock('convex/react', () => ({
  useQueries: (queries: unknown) => useQueriesMock(queries),
}));

const ref = qRef<Record<string, never>, number>('test:getNumber');

describe('useSafeQuery', () => {
  it('returns the query result when it succeeds', () => {
    useQueriesMock.mockReturnValue({ result: 42 });
    const { result } = renderHook(() => useSafeQuery(ref, {}));
    expect(result.current).toBe(42);
  });

  it('returns undefined instead of throwing when the query errors', () => {
    useQueriesMock.mockReturnValue({ result: new Error('UNAUTHORIZED') });
    const { result } = renderHook(() => useSafeQuery(ref, {}));
    expect(result.current).toBeUndefined();
  });

  it('subscribes to nothing when skipped', () => {
    useQueriesMock.mockReturnValue({});
    const { result } = renderHook(() => useSafeQuery(ref, 'skip'));
    expect(result.current).toBeUndefined();
    expect(useQueriesMock).toHaveBeenLastCalledWith({});
  });
});
