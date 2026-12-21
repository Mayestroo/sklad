import { API_BASE_URL, ApiError } from './api';
import type {
  ReportExportFormat,
  ReportExportJobInfo,
  ReportRunParams,
} from '@shared/types';

export {
  formatAsOfTimestamp,
  formatDotDate,
  REPORT_PERIOD_PRESETS,
  resolveReportPeriodPreset,
  type ReportPeriodPreset,
} from './reports-format';

function parseFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return match?.[1]?.trim() || fallback;
}

export async function exportReportFile(params: {
  code: string;
  format: ReportExportFormat;
  body: ReportRunParams & { summaryTextOverride?: string; preparerNote?: string };
  token?: string;
  tenantId?: string;
  locale: string;
}): Promise<
  | { mode: 'sync'; blob: Blob; fileName: string }
  | { mode: 'async'; job: ReportExportJobInfo }
> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept-Language': params.locale,
  };
  if (params.token) headers.Authorization = `Bearer ${params.token}`;
  if (params.tenantId) headers['X-Tenant-Id'] = params.tenantId;

  const response = await fetch(`${API_BASE_URL}/reports/${params.code}/export`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...params.body, format: params.format }),
  });

  if (!response.ok) {
    let msg = `API Error: ${response.status}`;
    try {
      const data = (await response.json()) as { message?: string | string[] };
      if (data.message) {
        msg = Array.isArray(data.message) ? data.message.join('; ') : data.message;
      }
    } catch {
      // ignore parse error
    }
    throw new ApiError(response.status, msg);
  }

  if (response.status === 202) {
    const job = (await response.json()) as ReportExportJobInfo;
    return { mode: 'async', job };
  }

  const blob = await response.blob();
  const ext = params.format.toLowerCase();
  const fileName = parseFilename(
    response.headers.get('content-disposition'),
    `${params.code}.${ext}`,
  );
  return { mode: 'sync', blob, fileName };
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
