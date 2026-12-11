/** Camera features not yet in lib.dom (Image Capture extensions, Chrome Android). */
type Range = { min: number; max: number; step?: number };
type ExtCaps = MediaTrackCapabilities & { exposureCompensation?: Range; exposureMode?: string[]; frameRate?: Range };
type ExtSettings = MediaTrackSettings & { exposureCompensation?: number; exposureMode?: string; exposureTime?: number };

export type Camera = {
  /** Exposure compensation range in EV, or null if the browser can't set it (e.g. iOS Safari). */
  exposureRange: Range | null;
  setExposure(ev: number): Promise<void>;
  /** One-line summary of what the camera actually runs at, for the debug panel. */
  describe(): string;
};

/**
 * Start the rear camera. Asks for a high frame rate and negative exposure compensation:
 * both force shorter exposures, which means less motion blur (the screen is bright, so darker is fine).
 * Must be called from a user gesture on iOS.
 */
export async function startCamera(video: HTMLVideoElement, opts: { frameRate: number; exposureComp: number }): Promise<Camera> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 }, height: { ideal: 720 },
      frameRate: { ideal: opts.frameRate },
    },
  });
  video.srcObject = stream;
  await video.play();

  const track = stream.getVideoTracks()[0]!;
  const caps = (track.getCapabilities?.() ?? {}) as ExtCaps;
  const range = caps.exposureCompensation && caps.exposureCompensation.max > caps.exposureCompensation.min ? caps.exposureCompensation : null;
  const cam: Camera = {
    exposureRange: range,
    async setExposure(ev) {
      if (!range) return;
      const v = Math.min(range.max, Math.max(range.min, ev));
      const advanced = [{ ...(caps.exposureMode?.includes('continuous') ? { exposureMode: 'continuous' } : {}), exposureCompensation: v }];
      await track.applyConstraints({ advanced } as MediaTrackConstraints).catch(() => {});
    },
    describe() {
      const s = track.getSettings() as ExtSettings;
      const ev = s.exposureCompensation !== undefined ? ` ev ${s.exposureCompensation.toFixed(1)}` : ' ev n/a';
      return `cam ${s.width}x${s.height}@${s.frameRate?.toFixed(0) ?? '?'}${ev}${s.exposureTime ? ` exp ${s.exposureTime}` : ''}`;
    },
  };
  await cam.setExposure(opts.exposureComp);
  return cam;
}

/** Call fn once per new video frame (requestVideoFrameCallback when available, else animation frames). */
export function onEachFrame(video: HTMLVideoElement, fn: () => void): void {
  const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
  const schedule = rvfc ? (cb: () => void) => rvfc.call(video, cb) : (cb: () => void) => requestAnimationFrame(cb);
  const loop = () => { fn(); schedule(loop); };
  schedule(loop);
}
