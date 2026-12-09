declare module 'react-world-flags' {
  import type * as React from 'react';
  const Flag: React.FC<{ code: string; fallback?: React.ReactNode; height?: number | string; width?: number | string }>;
  export default Flag;
}
