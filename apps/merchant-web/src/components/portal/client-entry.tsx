'use client';
import dynamic from 'next/dynamic';
import type { LiveSection } from './portal-app';

/** The Dynamic SDK needs the browser (window, storage), so the live portal renders client-side only. */
const Loading = () => <main className="mx-auto max-w-4xl px-5 py-10 text-muted-foreground sm:px-10">Loading…</main>;
const PortalApp = dynamic(() => import('./portal-app'), { ssr: false, loading: Loading });
const AdminApp = dynamic(() => import('./admin-app'), { ssr: false, loading: Loading });

export function PortalClient({ section }: { section: LiveSection }) {
  return <PortalApp section={section} />;
}

export function AdminClient() {
  return <AdminApp />;
}
