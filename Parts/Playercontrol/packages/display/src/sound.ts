import type { MatchState, PlayerState, PopMsg } from '@playercontrol/shared';

const clips = ['lobby','portal','countdown','pop','points','victory','fanfare'] as const;
type Clip = typeof clips[number];
const buffers = new Map<Clip, AudioBuffer>();
const context = new AudioContext();
const output = context.createDynamicsCompressor();
output.connect(context.destination);
const ready = Promise.all(clips.map(async name => {
  const response = await fetch('/display/audio/' + name + '.wav');
  buffers.set(name, await context.decodeAudioData(await response.arrayBuffer()));
}));
let enabled = false;

let phase: MatchState['phase'] | undefined;
let stepAt = 0, popAt = 0;
const button = document.createElement('button');
button.textContent = 'Enable sound';
button.id = 'sound';
document.body.append(button);
button.onclick = async () => {
  if (enabled) {
    enabled = false;
    if (lobby) { lobby.source.stop(); lobby = undefined; }
    await context.suspend();
    button.textContent = 'Enable sound';
    return;
  }
  try {
    button.disabled = true;
    await context.resume();
    await ready;
    enabled = true;
    phase = undefined;
    button.textContent = 'Mute';
  } catch { button.textContent = 'Audio unavailable'; }
  finally { button.disabled = false; }
};

function play(name: Clip, volume: number, offset = 0, duration?: number, loop = false, delay = 0) {
  const source = context.createBufferSource();
  source.buffer = buffers.get(name)!;
  source.loop = loop;
  const gain = context.createGain();
  const start = context.currentTime + delay;
  const length = duration ?? source.buffer.duration - offset;
  gain.gain.setValueAtTime(loop ? 0 : volume, start);
  if (loop) gain.gain.linearRampToValueAtTime(volume, start + .6);
  else {
    gain.gain.setValueAtTime(volume, start + length * .72);
    gain.gain.linearRampToValueAtTime(0, start + length);
  }
  source.connect(gain).connect(output);
  source.start(start, offset);
  if (!loop) source.stop(start + length);
  return { gain, source };
}
let lobby: ReturnType<typeof play> | undefined;
export function updateSound(match: MatchState, players: PlayerState[]) {
  if (!enabled) return;
  const now = context.currentTime;
  if (phase !== match.phase) {
    if (lobby) {
      lobby.gain.gain.cancelScheduledValues(now);
      lobby.gain.gain.setTargetAtTime(0, now, .15);
      lobby.source.stop(now + .8);
      lobby = undefined;
    }
    phase = match.phase;
    const remaining = match.timeLeft ?? 0;
    if (phase === 'lobby') lobby = play('lobby', .23, 0, undefined, true);
    if (phase === 'intro') play('portal', .35, 0, 1.65);
    if (phase === 'countdown') {
      [0, 1.25, 2.45, 3.48].forEach((offset, index) => {
        const delay = remaining - 3 + index;
        if (delay > -.2) play('countdown', .65, offset, index === 3 ? 1.18 : .75, false, Math.max(0, delay));
      });
    }
    if (phase === 'results' && remaining > 0) {
      const flourish = match.crowned.length && remaining > 5 ? 2 : 0;
      if (flourish) play('fanfare', .26, 18, flourish + .15);
      play('victory', .33, 0, remaining - flourish, false, flourish);
    }
  }
  // A single quiet footfall rhythm for the room, regardless of player count.
  if (now >= stepAt && players.some(p => p.conf > 0 && Math.hypot(p.vx, p.vy) > .035)) {
    const step = play('pop', .075, .38, .13);
    step.source.playbackRate.value = .45 + Math.random() * .08;
    stepAt = now + .29;
  }
}
export function popSound(pop: PopMsg) {
  if (!enabled || context.currentTime < popAt) return;
  popAt = context.currentTime + .05;
  play('pop', .46, .38, .39);
  play('points', pop.points > 1 ? .28 : .13, pop.points > 1 ? 2.21 : 0, .66, false, .065);
}
