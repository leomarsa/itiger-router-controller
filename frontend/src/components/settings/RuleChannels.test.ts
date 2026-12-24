import { describe, it, expect } from 'vitest';
import { toggleChannel } from './RuleChannels';

describe('toggleChannel', () => {
  it('goes from all channels to all but one, and back to all', () => {
    expect(toggleChannel(null, [1, 2, 3], 2)).toEqual([1, 3]);
    expect(toggleChannel([1, 3], [1, 2, 3], 2)).toBeNull();
  });
  it('can leave none, and drops channels that were deleted', () => {
    expect(toggleChannel([1], [1, 2], 1)).toEqual([]);
    expect(toggleChannel([9], [1, 2], 1)).toEqual([1]);
  });
});
