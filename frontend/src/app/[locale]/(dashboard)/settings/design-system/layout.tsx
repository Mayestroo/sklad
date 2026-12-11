import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';

/** The component gallery is a development tool: production builds answer 404. */
export default function DesignSystemLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === 'production') notFound();
  return children;
}
