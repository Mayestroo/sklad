import { BadRequestException } from '@nestjs/common';
import type { FileInterceptor } from '@nestjs/platform-express';

type MulterOptions = NonNullable<Parameters<typeof FileInterceptor>[1]>;

/**
 * Largest opening-balance workbook accepted. The file is held in memory and
 * parsed whole by ExcelJS, so the limit bounds both RAM and CPU per request.
 * A few thousand opening lines take well under 1 MB.
 */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

const XLSX_EXTENSION = /\.xlsx$/i;

type UploadRequest = { locale?: string };
type UploadFile = { originalname: string };

/** Accepts only .xlsx files; anything else is refused before it is read. */
export function xlsxFileFilter(
  req: UploadRequest,
  file: UploadFile,
  callback: (error: Error | null, acceptFile: boolean) => void,
): void {
  if (XLSX_EXTENSION.test(file.originalname)) {
    callback(null, true);
    return;
  }
  callback(
    new BadRequestException(
      req.locale === 'ru'
        ? 'Загрузите файл Excel в формате .xlsx'
        : 'Faqat .xlsx formatidagi Excel faylini yuklang',
    ),
    false,
  );
}

/**
 * Multer options for the opening-balance import routes: one .xlsx file of at
 * most MAX_IMPORT_FILE_BYTES and no other multipart fields. A larger file is
 * answered 413 by Nest.
 */
export const IMPORT_UPLOAD_OPTIONS: MulterOptions = {
  limits: {
    fileSize: MAX_IMPORT_FILE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
  },
  fileFilter: xlsxFileFilter,
};
