// frontend/js/router.js
// ─────────────────────────────────────────────────────────────────────────────
// Hash-based router. URLs look like: /store.html#/products, /store.html#/product/slug
//
// Why hash routing?
//   - No server configuration needed (works on Netlify static hosting)
//   - Back/forward buttons work correctly
//   - Deep links are shareable
//
// Usage:
//   import { router } from './router.js';
//   router.on('/product/:slug', ({ slug }) => loadProductPage(slug));
//   router.navigate('/product/classic-white-tee');
// ─────────────────────────────────────────────────────────────────────────────

const routes = [];

export const router = {
  // Register a route pattern and its handler
  on(pattern, handler) {
    routes.push({ pattern, handler, regex: patternToRegex(pattern) });
    return this;
  },

  // Programmatic navigation
  navigate(path) {
    window.location.hash = path;
  },

  // Start listening — call once on page load
  init() {
    window.addEventListener('hashchange', () => this._dispatch());
    this._dispatch(); // handle the initial URL
  },

  _dispatch() {
    const hash = window.location.hash.slice(1) || '/';
    let matched = false;

    for (const route of routes) {
      const params = matchRoute(route.regex, route.pattern, hash);
      if (params !== null) {
        route.handler(params);
        matched = true;
        break;
      }
    }

    if (!matched) {
      const notFound = routes.find(r => r.pattern === '*');
      if (notFound) notFound.handler({});
    }
  },
};

// ── Helpers ────────────────────────────────────────────────────────────────
function patternToRegex(pattern) {
  if (pattern === '*') return /.*/;
  const escaped = pattern
    .replace(/[-[\]{}()*+?.,\\^$|#\s]/g, (c) => c === ':' ? c : `\\${c}`)
    .replace(/:([a-zA-Z]+)/g, '(?<$1>[^/]+)');
  return new RegExp(`^${escaped}$`);
}

function matchRoute(regex, pattern, path) {
  const match = path.match(regex);
  if (!match) return null;
  return match.groups || {};
}