'use client';

import { AlertTriangle, ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils';
import { formatAsOfTimestamp, formatDotDate } from '@/lib/reports-client';
import type {
  ReportColumnDef,
  ReportResult,
  ReportRow,
} from '@shared/types';

function formatCellValue(
  col: ReportColumnDef,
  row: ReportRow,
  locale: 'uz' | 'ru',
): string {
  const raw = row.cells[col.key];
  if (raw === null || raw === undefined || raw === '') return '—';
  if (col.type === 'date' && typeof raw === 'string') return formatDotDate(raw);
  if (col.type === 'percent' && typeof raw === 'number') {
    const sign = raw > 0 ? '+' : '';
    return `${sign}${formatPercent(raw)}`;
  }
  if (col.type === 'money' && typeof raw === 'number') {
    const currency = col.fixedCurrency || (col.currencyKey ? String(row.cells[col.currencyKey] ?? '') : '');
    if (currency) return formatCurrency(raw, locale, currency);
    return formatNumber(raw);
  }
  if (col.type === 'number' && typeof raw === 'number') {
    return formatNumber(raw);
  }
  return String(raw);
}

interface ReportViewProps {
  report: ReportResult;
  locale: 'uz' | 'ru';
  labels: {
    asOf: string;
    summaryTitle: string;
    emptyData: string;
    total: string;
    attentionTitle: string;
    preparedBy: string;
    approvedBy: string;
    poweredBy: string;
    preparerNoteLabel: string;
  };
  preparerNote?: string | null;
  interactiveLinks?: boolean;
  /** Read-only public mode always renders light-friendly document card layout. */
  publicDocumentMode?: boolean;
}

export function ReportView({
  report,
  locale,
  labels,
  preparerNote,
  interactiveLinks = true,
  publicDocumentMode = false,
}: ReportViewProps) {
  const totalsCurrencies = Object.keys(report.totalsByCurrency);

  return (
    <div
      className="report-doc"
      style={{
        display: 'grid',
        gap: 'var(--space-5)',
        color: 'var(--color-text-primary)',
      }}
    >
      {/* Header block — self-contained even outside platform */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
          padding: 'var(--space-5)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
          background: 'var(--color-surface)',
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-semibold)' }}>
            {report.meta.companyName[locale]}
          </div>
          <h2 style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-xl)', fontWeight: 'var(--font-bold)' }}>
            {report.meta.title[locale]}
          </h2>
          <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            {formatDotDate(report.meta.periodFrom)} – {formatDotDate(report.meta.periodTo)}
          </p>
        </div>
        <div style={{ textAlign: 'right', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          <div>{labels.asOf.replace('{value}', formatAsOfTimestamp(report.meta.asOf))}</div>
          {report.meta.preparedBy && (
            <div style={{ marginTop: 'var(--space-1)' }}>
              {labels.preparedBy}: <strong>{report.meta.preparedBy}</strong>
            </div>
          )}
          {publicDocumentMode && report.meta.confidentialWatermark && (
            <div
              style={{
                display: 'inline-block',
                marginTop: 'var(--space-2)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--color-error-50)',
                color: 'var(--color-error-700)',
                fontWeight: 'var(--font-semibold)',
              }}
            >
              MAXFIY
            </div>
          )}
        </div>
      </div>

      {/* Plain-language summary */}
      <section
        aria-label={labels.summaryTitle}
        style={{
          padding: 'var(--space-4) var(--space-5)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-info-100)',
          background: 'var(--color-info-50)',
          display: 'grid',
          gap: 'var(--space-2)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)' }}>
          <Info size={16} aria-hidden />
          <span>{labels.summaryTitle}</span>
        </div>
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', lineHeight: 1.6 }}>
          {report.summaryText}
        </p>
        {preparerNote && (
          <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', fontStyle: 'italic' }}>
            {labels.preparerNoteLabel}: {preparerNote}
          </p>
        )}
      </section>

      {/* Currency-segregated KPI cards */}
      {report.kpis.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 'var(--space-3)',
          }}
        >
          {report.kpis.map((kpi) => (
            <div
              key={kpi.key}
              style={{
                padding: 'var(--space-4)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-surface)',
                display: 'grid',
                gap: 'var(--space-2)',
              }}
            >
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 'var(--font-semibold)' }}>
                {kpi.label[locale]}
              </div>
              {kpi.values.map((v, idx) => {
                const positive = (v.changePercent ?? 0) > 0;
                const negative = (v.changePercent ?? 0) < 0;
                return (
                  <div key={`${kpi.key}-${v.currency ?? idx}`} style={{ display: 'grid', gap: 2 }}>
                    <div
                      className="tabular-nums"
                      style={{
                        fontSize: 'var(--text-lg)',
                        fontWeight: 'var(--font-bold)',
                        color: v.value < 0 ? 'var(--color-error-700)' : 'var(--color-text-primary)',
                      }}
                    >
                      {v.currency
                        ? formatCurrency(v.value, locale, v.currency)
                        : formatNumber(v.value)}
                    </div>
                    {v.changePercent !== null && v.changePercent !== undefined && (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 'var(--text-xs)',
                          color: positive
                            ? 'var(--color-success-700)'
                            : negative
                              ? 'var(--color-error-700)'
                              : 'var(--color-text-secondary)',
                        }}
                      >
                        {positive && <ArrowUpRight size={14} aria-hidden />}
                        {negative && <ArrowDownRight size={14} aria-hidden />}
                        <span>{positive ? '+' : ''}{formatPercent(v.changePercent)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {/* Attention items (max 5) */}
      {report.attentionItems && report.attentionItems.length > 0 && (
        <section
          aria-label={labels.attentionTitle}
          style={{
            padding: 'var(--space-4) var(--space-5)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-warning-200)',
            background: 'var(--color-warning-50)',
            display: 'grid',
            gap: 'var(--space-2)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontWeight: 'var(--font-semibold)', fontSize: 'var(--text-sm)', color: 'var(--color-warning-800)' }}>
            <AlertTriangle size={16} aria-hidden />
            <span>{labels.attentionTitle}</span>
          </div>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 'var(--space-2)' }}>
            {report.attentionItems.map((item) => (
              <li
                key={item.key}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                  fontSize: 'var(--text-sm)',
                }}
              >
                <span>
                  {interactiveLinks && item.href ? (
                    <Link href={item.href} style={{ textDecoration: 'underline', color: 'inherit' }}>
                      {item.title[locale]}
                    </Link>
                  ) : (
                    item.title[locale]
                  )}
                </span>
                <strong className="tabular-nums">{item.detail[locale]}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Primary Table (desktop) & Cards (mobile) */}
      {report.rows.length === 0 ? (
        <div
          style={{
            padding: 'var(--space-6)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface)',
            textAlign: 'center',
            color: 'var(--color-text-secondary)',
            fontSize: 'var(--text-sm)',
          }}
        >
          {labels.emptyData}
        </div>
      ) : (
        <div
          style={{
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface)',
            overflowX: 'auto',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
            <thead>
              <tr style={{ background: 'var(--color-bg-subtle)', borderBottom: '1px solid var(--color-border)' }}>
                {report.columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    style={{
                      padding: 'var(--space-3)',
                      textAlign: col.align === 'right' ? 'right' : 'left',
                      fontWeight: 'var(--font-semibold)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {col.label[locale]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.id} style={{ borderBottom: '1px solid var(--color-border-light)' }}>
                  {report.columns.map((col, idx) => {
                    const text = formatCellValue(col, row, locale);
                    return (
                      <td
                        key={col.key}
                        className={col.align === 'right' ? 'tabular-nums' : undefined}
                        style={{
                          padding: 'var(--space-3)',
                          textAlign: col.align === 'right' ? 'right' : 'left',
                          whiteSpace: col.type === 'date' || col.type === 'money' ? 'nowrap' : undefined,
                        }}
                      >
                        {idx === 0 && interactiveLinks && row.href ? (
                          <Link href={row.href} style={{ color: 'var(--color-primary-600)', textDecoration: 'none' }}>
                            {text}
                          </Link>
                        ) : (
                          text
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {totalsCurrencies.length > 0 && (
              <tfoot>
                {totalsCurrencies.map((curr) => (
                  <tr
                    key={curr}
                    style={{
                      background: 'var(--color-info-50)',
                      borderTop: '1px solid var(--color-border)',
                      fontWeight: 'var(--font-semibold)',
                    }}
                  >
                    {report.columns.map((col, idx) => {
                      if (idx === 0) {
                        return (
                          <td key={col.key} style={{ padding: 'var(--space-3)' }}>
                            {labels.total} ({curr})
                          </td>
                        );
                      }
                      const totalVal = report.totalsByCurrency[curr]?.[col.key];
                      if (col.summable && col.type === 'money' && totalVal !== undefined) {
                        return (
                          <td
                            key={col.key}
                            className="tabular-nums"
                            style={{ padding: 'var(--space-3)', textAlign: 'right', whiteSpace: 'nowrap' }}
                          >
                            {formatCurrency(totalVal, locale, curr)}
                          </td>
                        );
                      }
                      return <td key={col.key} style={{ padding: 'var(--space-3)' }} />;
                    })}
                  </tr>
                ))}
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* Executive detail sections */}
      {report.sections?.map((sec) => (
        <section
          key={sec.key}
          style={{
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface)',
            overflowX: 'auto',
          }}
        >
          <div style={{ padding: 'var(--space-3) var(--space-4)', borderBottom: '1px solid var(--color-border)', fontWeight: 'var(--font-semibold)' }}>
            {sec.title[locale]}
          </div>
          {sec.rows.length === 0 ? (
            <div style={{ padding: 'var(--space-4)', color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              {labels.emptyData}
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
              <thead>
                <tr style={{ background: 'var(--color-bg-subtle)' }}>
                  {sec.columns.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      style={{
                        padding: 'var(--space-2) var(--space-3)',
                        textAlign: col.align === 'right' ? 'right' : 'left',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {col.label[locale]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sec.rows.slice(0, 100).map((row) => (
                  <tr key={row.id} style={{ borderTop: '1px solid var(--color-border-light)' }}>
                    {sec.columns.map((col) => (
                      <td
                        key={col.key}
                        className={col.align === 'right' ? 'tabular-nums' : undefined}
                        style={{
                          padding: 'var(--space-2) var(--space-3)',
                          textAlign: col.align === 'right' ? 'right' : 'left',
                          whiteSpace: col.type === 'date' || col.type === 'money' ? 'nowrap' : undefined,
                        }}
                      >
                        {formatCellValue(col, row, locale)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}

      {/* Signature block & powered-by footer (TZ §6.1, §7.1) */}
      {(report.meta.requiresSignature || report.meta.showPoweredByFooter) && (
        <footer
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            paddingTop: 'var(--space-4)',
            borderTop: '1px solid var(--color-border)',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-secondary)',
          }}
        >
          {report.meta.requiresSignature && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-5)' }}>
              <div>
                <div>{labels.preparedBy}:</div>
                <div style={{ marginTop: 'var(--space-6)', borderBottom: '1px solid var(--color-border)' }} />
                <div style={{ marginTop: 'var(--space-1)' }}>{report.meta.preparedBy || '________________'}</div>
              </div>
              <div>
                <div>{labels.approvedBy}:</div>
                <div style={{ marginTop: 'var(--space-6)', borderBottom: '1px solid var(--color-border)' }} />
                <div style={{ marginTop: 'var(--space-1)' }}>________________</div>
              </div>
            </div>
          )}
          {report.meta.showPoweredByFooter && (
            <div style={{ textAlign: 'center', opacity: 0.75 }}>{labels.poweredBy}</div>
          )}
        </footer>
      )}
    </div>
  );
}
