import { BadRequestException } from '@nestjs/common';
import {
  IMPORT_UPLOAD_OPTIONS,
  MAX_IMPORT_FILE_BYTES,
  xlsxFileFilter,
} from './import-upload';

function runFilter(originalname: string, locale?: string) {
  let result: { error: Error | null; accepted: boolean } | undefined;
  xlsxFileFilter({ locale }, { originalname }, (error, accepted) => {
    result = { error, accepted };
  });
  return result!;
}

describe('opening-balance import upload', () => {
  it('accepts .xlsx files whatever the case of the extension', () => {
    expect(runFilter('balances.xlsx')).toEqual({ error: null, accepted: true });
    expect(runFilter('BALANCES.XLSX')).toEqual({ error: null, accepted: true });
  });

  it.each(['old.xls', 'data.csv', 'evil.xlsx.exe', 'noextension', 'x.xlsm'])(
    'refuses %s with a 400',
    (name) => {
      const { error, accepted } = runFilter(name);
      expect(accepted).toBe(false);
      expect(error).toBeInstanceOf(BadRequestException);
    },
  );

  it('answers in the request locale', () => {
    expect(runFilter('a.csv', 'ru').error?.message).toMatch(/xlsx/);
    expect(runFilter('a.csv', 'ru').error?.message).toMatch(/Загрузите/);
    expect(runFilter('a.csv').error?.message).toMatch(/Faqat/);
  });

  it('limits the upload to one file of at most 5 MB and no other fields', () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(IMPORT_UPLOAD_OPTIONS.limits).toEqual({
      fileSize: MAX_IMPORT_FILE_BYTES,
      files: 1,
      fields: 0,
      parts: 1,
    });
    expect(IMPORT_UPLOAD_OPTIONS).toMatchObject({ fileFilter: xlsxFileFilter });
  });
});
