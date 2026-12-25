import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';

// GitHub Pages serves this repo at https://<user>.github.io/hs-events/, so
// assets need that prefix in production. Locally the base stays '/'.
// Override with BASE_PATH if the site ever moves to its own domain.
const base = process.env.BASE_PATH ?? (process.env.NODE_ENV === 'production' ? '/hs-events/' : '/');

// Port 5174 so this can run alongside the HighSocietyScape dev server on 5173.
//
// `strictPort` only while that 5174 is our own choice: asked for a port and
// silently given a different one is how you end up reading a stale tab and
// wondering why an edit did nothing. But a harness that assigns a port through
// PORT has already decided, and failing on it would just refuse to start a
// second copy of this app — which is the ordinary case when one is already
// running from another session.
const port = Number(process.env.PORT) || 5174;

/**
 * Gives each build a name, in the page and in version.json beside it, so an
 * open page can tell that a newer one is out (src/lib/version.js). The name is
 * a hash of the built page, whose file names carry the hashes of everything
 * they load: a deploy that changed nothing keeps it.
 */
function versionFile() {
  return {
    name: 'hs-version',
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (!page) this.error('version.json needs index.html to be built first');
      const version = createHash('sha256').update(page.source).digest('hex').slice(0, 12);
      page.source = page.source.replace('</head>', `  <meta name="hs-version" content="${version}" />\n  </head>`);
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), versionFile()],
  server: { port, strictPort: !process.env.PORT },
});
