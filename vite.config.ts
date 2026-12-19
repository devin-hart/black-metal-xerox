import { defineConfig, loadEnv, type Plugin } from 'vite';

// Shared dirthaven.net stylesheet (single source: dirthaven.net repo, public/dh.css).
// Build → production URL. Dev → the local site dev server if it's running, else production.
// Override either with DH_CSS=<url> in the shell.
const DH_CSS_PROD = 'https://www.dirthaven.net/dh.css';
const DH_CSS_LOCAL = 'http://localhost:4321/dh.css';

function dhCss(serve: boolean, override: string | undefined): Plugin {
  let lastHref = '';
  return {
    name: 'dirthaven-dh-css',
    async transformIndexHtml() {
      let href = override || DH_CSS_PROD;
      let note = '';
      if (serve && !override) {
        try {
          const res = await fetch(DH_CSS_LOCAL, { signal: AbortSignal.timeout(500) });
          if (res.ok) href = DH_CSS_LOCAL;
          else note = ` (local site answered ${res.status})`;
        } catch (e) {
          note = ` (site dev server not reachable at ${DH_CSS_LOCAL}: ${(e as Error).message})`;
        }
      }
      if (href !== lastHref) {
        console.info(`[dh-css] using ${href}${note}`);
        lastHref = href;
      }
      return [{ tag: 'link', attrs: { rel: 'stylesheet', href }, injectTo: 'head-prepend' }];
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  plugins: [dhCss(command === 'serve', loadEnv(mode, '.', 'DH_').DH_CSS)],
}));
