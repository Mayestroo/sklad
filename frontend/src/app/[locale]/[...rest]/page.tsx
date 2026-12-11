import { notFound } from 'next/navigation';

/**
 * Catches addresses that match no page under [locale], so they get the
 * localized [locale]/not-found.tsx (inside the app layout) instead of
 * Next.js's built-in English 404.
 */
export default function CatchAllPage() {
  notFound();
}
