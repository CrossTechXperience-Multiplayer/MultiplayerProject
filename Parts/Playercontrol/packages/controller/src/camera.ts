/** Start the rear camera in the given video element. Must be called from a user gesture on iOS. */
export async function startCamera(video: HTMLVideoElement): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.srcObject = stream;
  await video.play();
}

/** Call fn once per new video frame (requestVideoFrameCallback when available, else animation frames). */
export function onEachFrame(video: HTMLVideoElement, fn: () => void): void {
  const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
  const schedule = rvfc ? (cb: () => void) => rvfc.call(video, cb) : (cb: () => void) => requestAnimationFrame(cb);
  const loop = () => { fn(); schedule(loop); };
  schedule(loop);
}
