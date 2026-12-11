import type { Plugin } from 'vite';

/**
 * js-aruco2 exports via top-level `this` (not module.exports), which Vite's bundler treats as ESM
 * without exports. Wrap its two files so `import aruco from 'js-aruco2'` gives { AR } like in Node.
 */
export function arucoCjs(): Plugin {
  return {
    name: 'js-aruco2-cjs',
    enforce: 'pre',
    transform(code, id) {
      const m = /js-aruco2[\\/]src[\\/](aruco|cv)\.js$/.exec(id);
      if (!m) return null;
      const head = m[1] === 'aruco' ? "import __cv from './cv.js';\n" : '';
      const body = code.replace("require('./cv')", '__cv');
      return { code: `${head}const __m = {};\n(function () {\n${body}\n}).call(__m);\nexport default __m;\n`, map: null };
    },
  };
}
