declare module 'js-aruco2' {
  type Pt = { x: number; y: number };
  type Img = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
  type Found = { id: number; corners: Pt[]; hammingDistance: number };
  /** Internals used by our multi-threshold detect (see shared/src/aruco.ts). */
  type Detector = {
    grey: unknown; thres: unknown; binary: unknown[]; contours: unknown;
    detect(img: Img): Found[];
    findCandidates(contours: unknown, minSize: number, epsilon: number, minLength: number): Pt[][];
    clockwiseCorners(c: Pt[][]): Pt[][];
    notTooNear(c: Pt[][], minDist: number): Pt[][];
    findMarkers(grey: unknown, c: Pt[][], warpSize: number): Found[];
  };
  const aruco: {
    AR: {
      DICTIONARIES: Record<string, { nBits: number; tau: number | null; codeList: (number | string | number[])[] }>;
      Detector: new (cfg?: { dictionaryName?: string; maxHammingDistance?: number }) => Detector;
      Dictionary: new (name: string) => { codeList: string[]; markSize: number };
    };
  };
  export default aruco;
}

declare module 'js-aruco2/src/cv.js' {
  const cv: {
    CV: {
      grayscale(img: unknown, dst: unknown): void;
      adaptiveThreshold(src: unknown, dst: unknown, kernelSize: number, threshold: number): void;
      findContours(src: unknown, binary: unknown[]): unknown;
    };
  };
  export default cv;
}
