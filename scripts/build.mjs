import { build as bundle } from 'esbuild'; import { build as ui } from 'vite'; import react from '@vitejs/plugin-react'; import { copyFileSync, existsSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
const node = { bundle: true, platform: 'node', target: 'node24', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
await Promise.all([
  bundle({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.mjs', format: 'esm' }),
  bundle({ ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/main/preload.cjs', format: 'cjs' }),
  ui({ root: 'src/ui', base: './', logLevel: 'warn', configFile: false, plugins: [react()], build: { outDir: '../../dist/ui', emptyOutDir: true, target: 'chrome140', chunkSizeWarningLimit: 2000 } }),
]);
if (existsSync('assets/icon.png')) copyFileSync('assets/icon.png', 'dist/main/icon.png');
console.log('built');
