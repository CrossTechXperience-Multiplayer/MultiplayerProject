import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const port = process.env.GAME_PORT || '8443';
const secret = process.env.GAME_SECRET || randomBytes(32).toString('hex');
const portal = spawn(process.execPath, ['--env-file-if-exists=.env', 'server.mjs'], {
  cwd: fileURLToPath(new URL('../PlayerPortal/', import.meta.url)),
  env: { ...process.env, HOST: '127.0.0.1', PORT: '0', GAME_SECRET: secret, SIMULATOR: '0',
    CONTROLLER_URL: '/', INTEGRATED: '1', NODE_ENV: 'production', DB_FILE: 'game.sqlite' },
  stdio: ['ignore','pipe','inherit'],
});
let game;
portal.on('exit', code => { game?.kill(); process.exitCode = code || 1; });
const [line] = await once(portal.stdout,'data');
const address = /listening on (\d+)/.exec(String(line));
if (!address) throw Error('Could not start the player portal');
game = spawn(process.execPath, ['packages/server/dist/index.js'], {
  env: { ...process.env, PORT: port, HTTPS: 'on', INTEGRATED: '1', LEADERBOARD_SECRET: secret,
    LEADERBOARD_URL: 'http://127.0.0.1:' + address[1], LEADERBOARD_PUBLIC_URL: '/portal/',
    PUBLIC_URL: '/portal/', HIGHSCORE_REFRESH_MS: '3000' },
  stdio: 'inherit',
});
game.on('exit', () => portal.kill());
for (const [name, addresses] of Object.entries(networkInterfaces())) {
  for (const ip of addresses || []) if (ip.family === 'IPv4' && !ip.internal && !ip.address.startsWith('169.254.'))
    console.log(name, 'https://' + ip.address + ':' + port + '/display/');
}
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => { game.kill(); portal.kill(); });
