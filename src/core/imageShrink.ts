export type BrandImageKind = "logo" | "signature";

const TARGET_BOX: Record<BrandImageKind, { maxW: number; maxH: number }> = {
  logo: { maxW: 360, maxH: 150 },
  signature: { maxW: 320, maxH: 130 },
};

const MAX_BYTES = 36_000;

/** Computes target dimensions fitting inside maxW x maxH without upscaling. */
export function computeFitSize(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: maxW, height: maxH };
  const scale = Math.min(1, maxW / srcW, maxH / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function estimateDataUrlKB(dataUrl: string): number {
  if (!dataUrl) return 0;
  const idx = dataUrl.indexOf(",");
  const b64Len = idx >= 0 ? dataUrl.length - idx - 1 : dataUrl.length;
  const bytes = Math.round((b64Len * 3) / 4);
  return Math.max(1, Math.round(bytes / 1024));
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error("Unsupported image"));
    img.src = src;
  });
}

function canvasHasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] < 248) return true;
    }
  } catch {
    // Ignore readback errors
  }
  return false;
}

/**
 * Automatically shrinks an uploaded logo or signature to invoice-crisp dimensions
 * (logo <= 360x150, signature <= 320x130) to minimize device and Drive storage.
 */
export async function shrinkImageForStorage(
  file: File,
  kind: BrandImageKind,
): Promise<string> {
  const rawUrl = await readAsDataUrl(file);
  if (typeof document === "undefined") return rawUrl;

  try {
    const img = await loadImageElement(rawUrl);
    const box = TARGET_BOX[kind];
    const { width, height } = computeFitSize(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      box.maxW,
      box.maxH,
    );

    const renderPass = (w: number, h: number, forceOpaqueJpeg: boolean, quality: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return "";
      if (forceOpaqueJpeg) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      const keepPng =
        !forceOpaqueJpeg &&
        file.type === "image/png" &&
        canvasHasTransparency(ctx, w, h);
      return keepPng
        ? canvas.toDataURL("image/png")
        : canvas.toDataURL("image/jpeg", quality);
    };

    let out = renderPass(width, height, false, 0.8);
    if (!out) return rawUrl;

    // Step down quality/scale only if transparent PNG is unusually heavy
    for (const [scale, q] of [
      [1, 0.72],
      [0.8, 0.72],
      [0.65, 0.65],
    ] as const) {
      if (out.length * 0.75 <= MAX_BYTES) break;
      const candidate = renderPass(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
        true,
        q,
      );
      if (candidate && candidate.length < out.length) out = candidate;
    }

    return out.length < rawUrl.length ? out : rawUrl;
  } catch {
    return rawUrl;
  }
}
