// tsc does not copy hand-written or generated .d.ts files; the API client imports schema.d.ts.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
mkdirSync('dist/api', { recursive: true });
if (existsSync('src/api/schema.d.ts')) copyFileSync('src/api/schema.d.ts', 'dist/api/schema.d.ts');
