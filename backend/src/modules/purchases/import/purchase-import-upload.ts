import { BadRequestException } from '@nestjs/common';
import type { FileInterceptor } from '@nestjs/platform-express';

type MulterOptions = NonNullable<Parameters<typeof FileInterceptor>[1]>;

/** TZ §4: max 10 MB upload file, max 10,000 data rows (configurable). */
export const MAX_PURCHASE_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_PURCHASE_IMPORT_ROWS = 10_000;

const ALLOWED_EXTENSION = /\.(xlsx|csv)$/i;
const MACRO_EXTENSION = /\.(xlsm|xlsb|xlam|xltm)$/i;

type UploadRequest = { locale?: string };
type UploadFile = { originalname: string; mimetype?: string };

export function purchaseImportFileFilter(
  req: UploadRequest,
  file: UploadFile,
  callback: (error: Error | null, acceptFile: boolean) => void,
): void {
  const isRu = req.locale === 'ru';
  if (MACRO_EXTENSION.test(file.originalname)) {
    callback(
      new BadRequestException(
        isRu
          ? 'Файлы с макросами (.xlsm) запрещены из соображений безопасности. Загрузите .xlsx или .csv.'
          : 'Makroli fayllar (.xlsm) xavfsizlik sababli rad etiladi. Faqat .xlsx yoki .csv fayl yuklang.',
      ),
      false,
    );
    return;
  }

  if (ALLOWED_EXTENSION.test(file.originalname)) {
    callback(null, true);
    return;
  }

  callback(
    new BadRequestException(
      isRu
        ? 'Поддерживаются только файлы Excel (.xlsx) и CSV (.csv).'
        : 'Faqat Excel (.xlsx) va CSV (.csv) fayllari qabul qilinadi.',
    ),
    false,
  );
}

export const PURCHASE_IMPORT_UPLOAD_OPTIONS: MulterOptions = {
  limits: {
    fileSize: MAX_PURCHASE_IMPORT_BYTES,
    files: 1,
    fields: 5,
    parts: 6,
  },
  fileFilter: purchaseImportFileFilter,
};
