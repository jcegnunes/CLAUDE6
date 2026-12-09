// Gera api/nfse.mjs (um arquivo só, com o node-forge embutido) para a Vercel.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
await build({
  entryPoints: [`${here}src/entry.ts`],
  outfile: `${here}api/nfse.mjs`,
  bundle: true, platform: 'node', format: 'esm', target: 'node20',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info'
});
