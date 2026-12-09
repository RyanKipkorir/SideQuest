import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Teach tailwind-merge our custom type scale and fonts; otherwise "text-h1 text-white" is read as
// two colours and the size gets dropped.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['hero', 'h1', 'h2', 'h3', 'body', 'caption', 'meta'] }],
      'font-family': [{ font: ['lato', 'lato-bold', 'lato-black', 'sans', 'sans-medium', 'sans-semibold', 'sans-bold'] }],
      rounded: [{ rounded: ['control', 'input', 'card', 'promo', 'sheet'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatUsdc = (amount: number, opts: { compact?: boolean } = {}) => {
  if (opts.compact && amount >= 1000) return `${(amount / 1000).toFixed(1)}k`;
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const formatDistance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

export const formatDuration = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

export const formatNumber = (n: number) => n.toLocaleString('en-US');

export const shortAddress = (addr: string) => `${addr.slice(0, 6)}…${addr.slice(-4)}`;
