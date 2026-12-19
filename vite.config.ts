import { defineConfig, loadEnv, type Plugin } from 'vite';

// Shared dirthaven.net look and templates (single source: the dirthaven.net repo).
// Injects dh.css (styles) and dh.js (<dh-footer>) from the site.
// Build → production. Dev → the local site dev server if it's running, else production.
// Override either with DH_ORIGIN=<origin> in the shell.
const DH_PROD = 'https://www.dirthaven.net';
const DH_LOCAL = 'http://localhost:4321';

function dirthaven(serve: boolean, override: string | undefined): Plugin {
  let lastOrigin = '';
  return {
    name: 'dirthaven-shared',
    async transformIndexHtml() {
      let origin = override || DH_PROD;
      let note = '';
      if (serve && !override) {
        try {
          const res = await fetch(`${DH_LOCAL}/dh.css`, { signal: AbortSignal.timeout(500) });
          if (res.ok) origin = DH_LOCAL;
          else note = ` (local site answered ${res.status})`;
        } catch (e) {
          note = ` (site dev server not reachable at ${DH_LOCAL}: ${(e as Error).message})`;
        }
      }
      if (origin !== lastOrigin) {
        console.info(`[dirthaven] using ${origin}/dh.css and /dh.js${note}`);
        lastOrigin = origin;
      }
      return [
        { tag: 'link', attrs: { rel: 'stylesheet', href: `${origin}/dh.css` }, injectTo: 'head-prepend' },
        { tag: 'script', attrs: { src: `${origin}/dh.js`, defer: true }, injectTo: 'head' },
      ];
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  plugins: [dirthaven(command === 'serve', loadEnv(mode, '.', 'DH_').DH_ORIGIN)],
}));
