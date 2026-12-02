/**
 * Extracts the dominant brand primary color from a logo image (File or URL)
 * using an offscreen HTML5 Canvas, ignoring transparent, near-white background,
 * and near-black text pixels when vibrant brand colors are present.
 */

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function getSaturation(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  if (max === min) return 0;
  const l = (max + min) / 2;
  const d = max - min;
  return l > 0.5 ? d / (2 - max - min) : d / (max + min);
}

function getLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function extractColorFromImageElement(img: HTMLImageElement): string | null {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, size, size);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    // Tainted canvas (CORS restriction on external URL)
    return null;
  }

  interface Bucket {
    rSum: number;
    gSum: number;
    bSum: number;
    count: number;
    score: number;
  }

  const vibrantBuckets = new Map<string, Bucket>();
  const fallbackBuckets = new Map<string, Bucket>();
  const step = 24;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Skip transparent or semi-transparent pixels
    if (a < 128) continue;

    // Skip near-white background pixels
    if (r > 238 && g > 238 && b > 238) continue;

    const qr = Math.floor(r / step);
    const qg = Math.floor(g / step);
    const qb = Math.floor(b / step);
    const key = `${qr}-${qg}-${qb}`;

    const existingFallback = fallbackBuckets.get(key) || {
      rSum: 0,
      gSum: 0,
      bSum: 0,
      count: 0,
      score: 0,
    };
    existingFallback.rSum += r;
    existingFallback.gSum += g;
    existingFallback.bSum += b;
    existingFallback.count += 1;
    existingFallback.score += 1;
    fallbackBuckets.set(key, existingFallback);

    // Skip near-black text/outline pixels for vibrant brand color detection
    if (r < 24 && g < 24 && b < 24) continue;

    const sat = getSaturation(r, g, b);
    // Filter out neutral grays if we are looking for brand colors
    if (sat < 0.12) continue;

    const weight = 0.35 + Math.pow(sat, 1.4) * 2.5;
    const existing = vibrantBuckets.get(key) || {
      rSum: 0,
      gSum: 0,
      bSum: 0,
      count: 0,
      score: 0,
    };
    existing.rSum += r;
    existing.gSum += g;
    existing.bSum += b;
    existing.count += 1;
    existing.score += weight;
    vibrantBuckets.set(key, existing);
  }

  const pickBest = (buckets: Map<string, Bucket>): Bucket | null => {
    let best: Bucket | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.score > best.score) {
        best = bucket;
      }
    }
    return best;
  };

  const chosen = pickBest(vibrantBuckets) || pickBest(fallbackBuckets);
  if (!chosen || chosen.count === 0) return null;

  let r = chosen.rSum / chosen.count;
  let g = chosen.gSum / chosen.count;
  let b = chosen.bSum / chosen.count;

  // Ensure extracted color isn't too bright for white text on primary UI buttons
  const lum = getLuminance(r, g, b);
  if (lum > 0.72) {
    const factor = 0.72 / lum;
    r *= factor;
    g *= factor;
    b *= factor;
  }

  return rgbToHex(r, g, b);
}

/**
 * Extracts the primary brand color from a local File object (no CORS issues).
 */
export async function extractPrimaryColorFromFile(file: File): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const color = extractColorFromImageElement(img);
      URL.revokeObjectURL(objectUrl);
      resolve(color);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

/**
 * Extracts the primary brand color from an image URL (requires CORS support on image host).
 */
export async function extractPrimaryColorFromUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || !url) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(extractColorFromImageElement(img));
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = url;
  });
}
