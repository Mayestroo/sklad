import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListPageDto } from './list-page.dto';
import { pageArgs, pageSlice } from './list-page';

describe('ListPageDto paging', () => {
  it('returns the whole list when no limit is asked (existing callers)', () => {
    expect(pageArgs(undefined)).toEqual({});
    expect(pageArgs({ page: 3 })).toEqual({});
    expect(pageSlice([1, 2, 3], { page: 2 })).toEqual([1, 2, 3]);
  });

  it('turns page and limit into skip and take', () => {
    expect(pageArgs({ limit: 50 })).toEqual({ skip: 0, take: 50 });
    expect(pageArgs({ limit: 50, page: 3 })).toEqual({ skip: 100, take: 50 });
    expect(pageSlice([1, 2, 3, 4, 5], { limit: 2, page: 2 })).toEqual([3, 4]);
    expect(pageSlice([1, 2, 3], { limit: 2, page: 5 })).toEqual([]);
  });

  it('accepts query strings and refuses out-of-range values', () => {
    const ok = plainToInstance(ListPageDto, { page: '2', limit: '50' });
    expect(validateSync(ok)).toHaveLength(0);
    expect(ok).toEqual({ page: 2, limit: 50 });
    for (const bad of [
      { limit: '0' },
      { limit: '500' },
      { page: '0' },
      { limit: '1.5' },
    ]) {
      expect(
        validateSync(plainToInstance(ListPageDto, bad)).length,
      ).toBeGreaterThan(0);
    }
  });
});
