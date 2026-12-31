// Gera api/nfse.mjs (NFS-e, com o node-forge) e api/email.mjs (e-mail da proposta, com o nodemailer) para a Vercel.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const common = {
  bundle: true, platform: 'node', format: 'esm', target: 'node20',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info'
};
// NFS-e Nacional (node-forge embutido)
await build({ ...common, entryPoints: [`${here}src/entry.ts`], outfile: `${here}api/nfse.mjs` });
// e-mail da proposta pelo Gmail/Google Workspace (nodemailer embutido)
await build({ ...common, entryPoints: [`${here}src/email.ts`], outfile: `${here}api/email.mjs` });
