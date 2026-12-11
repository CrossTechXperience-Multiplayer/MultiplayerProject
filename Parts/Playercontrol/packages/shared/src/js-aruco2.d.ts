declare module 'js-aruco2' {
  type Pt = { x: number; y: number };
  type Img = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
  const aruco: {
    AR: {
      Detector: new (cfg?: { dictionaryName?: string; maxHammingDistance?: number }) => {
        detect(img: Img): { id: number; corners: Pt[]; hammingDistance: number }[];
      };
      Dictionary: new (name: string) => { codeList: string[]; markSize: number };
    };
  };
  export default aruco;
}
