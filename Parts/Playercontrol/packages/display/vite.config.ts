import { defineConfig } from 'vite';
import { arucoCjs } from '../shared/vite-plugin-aruco.ts';

export default defineConfig({ base: '/display/', plugins: [arucoCjs()], build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' } });
