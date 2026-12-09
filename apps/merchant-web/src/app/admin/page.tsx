import type { Metadata } from 'next';
import { AdminClient } from '@/components/portal/client-entry';

export const metadata: Metadata = { title: 'Staff · Merchant approvals', robots: { index: false } };

export default function AdminPage() {
  return <AdminClient />;
}
