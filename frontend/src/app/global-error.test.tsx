import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import GlobalError from './global-error';

describe('GlobalError', () => {
  it('renders its own document in both languages, without translations or providers', () => {
    const html = renderToStaticMarkup(<GlobalError error={new Error('boom')} retry={vi.fn()} />);

    expect(html).toMatch(/^<html lang="uz">/);
    expect(html).toContain('Kutilmagan xatolik yuz berdi');
    expect(html).toContain('Произошла непредвиденная ошибка');
    expect(html).toContain('Qayta urinish · Повторить');
    // The error message itself is never shown (it may carry server details).
    expect(html).not.toContain('boom');
  });

  it('shows the digest so support can find the server log', () => {
    const error = Object.assign(new Error('x'), { digest: 'abc123' });
    expect(renderToStaticMarkup(<GlobalError error={error} retry={vi.fn()} />)).toContain('ID: abc123');
  });

  it('accepts a thrown value that is not an Error', () => {
    expect(() => renderToStaticMarkup(<GlobalError error="plain string" retry={vi.fn()} />)).not.toThrow();
  });
});
