import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListPageDto } from './list-page.dto';
import { findListPage, pageArgs, pageSlice } from './list-page';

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

describe('findListPage', () => {
  it('returns the plain array and never counts when no limit is asked', async () => {
    const find = jest.fn().mockResolvedValue(['a', 'b']);
    const count = jest.fn();

    await expect(findListPage(undefined, find, count)).resolves.toEqual([
      'a',
      'b',
    ]);
    expect(find).toHaveBeenCalledWith({});
    expect(count).not.toHaveBeenCalled();
  });

  it('returns one page with the total of the whole filtered list', async () => {
    const find = jest.fn().mockResolvedValue(['c']);
    const count = jest.fn().mockResolvedValue(41);

    await expect(
      findListPage({ page: 3, limit: 20 }, find, count),
    ).resolves.toEqual({ data: ['c'], total: 41, page: 3, limit: 20 });
    expect(find).toHaveBeenCalledWith({ skip: 40, take: 20 });
  });

  it('defaults to the first page', async () => {
    const result = await findListPage(
      { limit: 10 },
      jest.fn().mockResolvedValue([]),
      jest.fn().mockResolvedValue(0),
    );
    expect(result).toEqual({ data: [], total: 0, page: 1, limit: 10 });
  });
});
