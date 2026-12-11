/**
 * Write printable SVGs of the 4 markers to tools/out/ (same dictionary as the detector).
 * Usage: npm run markers [-- --quiet 2]   quiet = white border in cells (default 2)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MARKERS, MARKER_DICTIONARY, markerBits } from '../packages/shared/src/index.ts';

const qi = process.argv.indexOf('--quiet');
const quiet = qi > 0 ? Number(process.argv[qi + 1]) : 2;
const outDir = new URL('./out/', import.meta.url);
mkdirSync(outDir, { recursive: true });

for (const { id } of MARKERS) {
  const bits = markerBits(id), n = bits.length, size = n + 2 * quiet;
  let rects = '';
  bits.forEach((row, y) => row.forEach((white, x) => {
    if (!white) rects += `<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`;
  }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`
    + `<title>${MARKER_DICTIONARY} id ${id}</title><rect width="${size}" height="${size}" fill="#fff"/>${rects}</svg>\n`;
  writeFileSync(new URL(`marker-${id}.svg`, outDir), svg);
}
console.log(`Wrote ${MARKERS.length} markers to tools/out/`);
