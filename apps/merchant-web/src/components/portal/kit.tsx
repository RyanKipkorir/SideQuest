'use client';
import type { IconSvgElement } from '@hugeicons/react';
import { createApiClient, type components } from '@sidequest/shared/api';
import { DynamicProvider, useOnEvent, useUser } from '@dynamic-labs-sdk/react-hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { Icon, cn } from '@/components/ui';
import { dynamicClient, ensureEmbeddedWallet } from '@/lib/dynamic-client';

export type Schemas = components['schemas'];
export type MyMerchant = Schemas['MyMerchant'];
export type LocationView = Schemas['LocationView'];
export type ListingView = Schemas['ListingView'];

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000',
  getToken: () => dynamicClient.token,
});

export class ApiError extends Error {
  constructor(
    readonly status: number,
    body: unknown,
  ) {
    super(apiMessage(body));
  }
}

export function apiMessage(body: unknown, fallback = 'Something went wrong. Try again.'): string {
  const b = body as { message?: unknown; issues?: { path?: string; message: string }[] } | undefined;
  if (b?.issues?.[0]) return b.issues[0].path ? `${b.issues[0].path}: ${b.issues[0].message}` : b.issues[0].message;
  if (typeof b?.message === 'string') return b.message;
  if (body instanceof Error) return body.message;
  return fallback;
}

/** Unwraps an openapi-fetch result, throwing a readable ApiError on failure. */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (!response.ok) throw new ApiError(response.status, error);
  return data as T;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

/** Creates the embedded wallet once the member is signed in, and keeps the token carrying it. */
function WaasBootstrap() {
  const { data: user } = useUser();
  React.useEffect(() => {
    if (user) ensureEmbeddedWallet().catch((err) => console.warn('[dynamic] wallet setup failed', err));
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnEvent({ event: 'userChanged', listener: ({ user: u }) => void (u && ensureEmbeddedWallet().catch(() => {})) });
  return null;
}

export function PortalProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <DynamicProvider client={dynamicClient}>
        <WaasBootstrap />
        {children}
      </DynamicProvider>
    </QueryClientProvider>
  );
}

/** Re-renders when Dynamic rotates the access token, so queries keyed on it refetch. */
export function useAuthToken() {
  const [token, setToken] = React.useState(() => dynamicClient.token ?? null);
  useOnEvent({ event: 'tokenChanged', listener: () => setToken(dynamicClient.token ?? null) });
  return token;
}

// ---------- UI primitives (the landing page's tokens) ----------

export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn('rounded-card border border-border bg-card p-5 sm:p-6', className)}>{children}</section>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-semibold">{label}</span>
      {children}
      {error ? <span className="text-xs text-destructive">{error}</span> : hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  'h-11 w-full rounded-input border border-border bg-background px-3 text-sm outline-none transition focus:border-ring focus:ring-2 focus:ring-ring/30 disabled:opacity-60';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(inputClass, 'pr-8', props.className)} />;
}

export function Button({
  children,
  variant = 'primary',
  loading,
  icon,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'dark' | 'outline' | 'danger'; loading?: boolean; icon?: IconSvgElement }) {
  const styles = {
    primary: 'bg-primary text-primary-foreground hover:bg-accent',
    dark: 'bg-secondary text-secondary-foreground hover:bg-slate',
    outline: 'border border-border bg-card hover:bg-muted',
    danger: 'border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20',
  }[variant];
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className={cn('inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50', styles, className)}
    >
      {icon ? <Icon icon={icon} size={16} /> : null}
      {loading ? 'Working…' : children}
    </button>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-input border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error instanceof Error ? error.message : apiMessage(error)}
    </p>
  );
}

export function StatusBadge({ status }: { status: 'pending' | 'approved' | 'suspended' }) {
  const styles = {
    pending: 'border-warning/40 bg-warning/10 text-warning',
    approved: 'border-success/40 bg-success/10 text-success',
    suspended: 'border-destructive/40 bg-destructive/10 text-destructive',
  }[status];
  const label = { pending: 'Waiting for approval', approved: 'Live on the map', suspended: 'Suspended' }[status];
  return <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold', styles)}>{label}</span>;
}

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
