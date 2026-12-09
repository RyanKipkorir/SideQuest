import * as React from 'react';
import { Text as RNText, type TextProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/** Lets a parent (e.g. Button) set the default text style of its children. */
export const TextClassContext = React.createContext<string | undefined>(undefined);

/**
 * Typography scale. Lato for headings/stats, Open Sans for everything you read.
 *   hero 32 · h1 26 · h2 20 · h3 17 · body 14 · caption 12 · meta 10
 */
export const textVariants = cva('text-foreground', {
  variants: {
    variant: {
      hero: 'font-lato-black text-hero tracking-tight',
      h1: 'font-lato-black text-h1 tracking-tight',
      h2: 'font-lato-bold text-h2',
      h3: 'font-lato-bold text-h3',
      stat: 'font-lato-black text-h2',
      body: 'font-sans text-body',
      bodyStrong: 'font-sans-semibold text-body',
      label: 'font-sans-semibold text-caption',
      caption: 'font-sans text-caption',
      meta: 'font-sans-medium text-meta',
    },
    tone: {
      default: '',
      muted: 'text-muted-foreground',
      inverse: 'text-white',
      primary: 'text-primary',
      success: 'text-success',
      destructive: 'text-destructive',
    },
  },
  defaultVariants: { variant: 'body', tone: 'default' },
});

export type TextVariantProps = VariantProps<typeof textVariants>;

export function Text({ className, variant, tone, ...props }: TextProps & TextVariantProps & { className?: string }) {
  const contextClass = React.useContext(TextClassContext);
  return <RNText className={cn(textVariants({ variant, tone }), contextClass, className)} {...props} />;
}
