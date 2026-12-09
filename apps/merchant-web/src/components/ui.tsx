import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function Icon({ icon, size = 20, className, strokeWidth = 1.6 }: { icon: IconSvgElement; size?: number; className?: string; strokeWidth?: number }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={strokeWidth} className={className} />;
}

/** The mobile app's SIMULATED tag: anything not yet real carries it. */
export function SimulatedTag({ children = 'SIMULATED', className }: { children?: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-warning',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-xs font-semibold uppercase tracking-[0.2em] text-ring', className)}>{children}</p>;
}

type ButtonProps = { href: string; variant?: 'slant' | 'primary' | 'ghost' | 'dark'; children: ReactNode; className?: string } & Omit<
  ComponentProps<typeof Link>,
  'href' | 'className'
>;

export function ButtonLink({ href, variant = 'primary', children, className, ...rest }: ButtonProps) {
  if (variant === 'slant') {
    return (
      <Link
        href={href}
        {...rest}
        className={cn(
          'slant inline-flex h-14 min-w-56 items-center justify-center bg-primary px-8 font-display text-base tracking-[0.3em] text-primary-foreground shadow-[0_10px_40px_-10px_rgba(187,242,70,0.7)] transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary',
          className,
        )}
      >
        <span>{children}</span>
      </Link>
    );
  }
  const styles = {
    primary: 'bg-primary text-primary-foreground hover:bg-accent',
    dark: 'bg-secondary text-secondary-foreground hover:bg-slate',
    ghost: 'border border-white/25 bg-white/10 text-white backdrop-blur hover:bg-white/20',
  }[variant];
  return (
    <Link
      href={href}
      {...rest}
      className={cn(
        'inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        styles,
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" width={34} height={34} className="rounded-[10px]" />
      <span className={cn('font-display text-xl tracking-wide', dark ? 'text-foreground' : 'text-white')}>SIDEQUEST</span>
    </span>
  );
}
