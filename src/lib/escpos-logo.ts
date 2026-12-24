/**
 * Client-side ESC/POS Raster Logo Converter (GS v 0)
 * Converts a restaurant's logo URL into 1-bit monochrome ESC/POS raster bytes
 * using an offscreen HTML5 Canvas, with in-memory caching per URL.
 */

const logoBytesCache = new Map<string, Uint8Array | null>();

function buildRasterCommandBytes(widthPx: number, heightPx: number, bitmap: Uint8Array): Uint8Array {
  const widthBytes = widthPx / 8;
  const xL = widthBytes & 0xff;
  const xH = (widthBytes >> 8) & 0xff;
  const yL = heightPx & 0xff;
  const yH = (heightPx >> 8) & 0xff;

  // ESC a 1 (Center) + GS v 0 0 xL xH yL yH + bitmap + LF + ESC a 1 (keep center)
  const prefix = new Uint8Array([0x1b, 0x61, 0x01, 0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
  const suffix = new Uint8Array([0x0a, 0x1b, 0x61, 0x01]);
  const out = new Uint8Array(prefix.length + bitmap.length + suffix.length);
  out.set(prefix, 0);
  out.set(bitmap, prefix.length);
  out.set(suffix, prefix.length + bitmap.length);
  return out;
}

export async function imageUrlToEscposRaster(
  logoUrl: string,
  maxWidthPx = 512,
  maxHeightPx = 256
): Promise<Uint8Array | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !logoUrl) {
    return null;
  }

  const trimmedUrl = logoUrl.trim();
  if (!trimmedUrl) return null;

  if (logoBytesCache.has(trimmedUrl)) {
    return logoBytesCache.get(trimmedUrl) || null;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(new Error('Logo load timeout')), 1500);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Logo load error'));
      };
      el.src = trimmedUrl;
    });

    const natW = img.naturalWidth || img.width || maxWidthPx;
    const natH = img.naturalHeight || img.height || maxHeightPx;
    const scale = Math.min(maxWidthPx / natW, maxHeightPx / natH, 1);
    const rawW = Math.max(8, Math.round(natW * scale));
    // Round width up to multiple of 8 for GS v 0 byte alignment
    const width = Math.ceil(rawW / 8) * 8;
    const height = Math.max(8, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const offsetX = Math.floor((width - rawW) / 2);
    ctx.drawImage(img, offsetX, 0, rawW, height);

    const imgData = ctx.getImageData(0, 0, width, height).data;
    const widthBytes = width / 8;
    const bitmap = new Uint8Array(widthBytes * height);

    for (let y = 0; y < height; y++) {
      for (let xByte = 0; xByte < widthBytes; xByte++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = xByte * 8 + bit;
          const idx = (y * width + x) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];
          const a = imgData[idx + 3];
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          if (a > 96 && luminance < 210) {
            byteVal |= 1 << (7 - bit);
          }
        }
        bitmap[y * widthBytes + xByte] = byteVal;
      }
    }

    const rasterBytes = buildRasterCommandBytes(width, height, bitmap);
    logoBytesCache.set(trimmedUrl, rasterBytes);
    return rasterBytes;
  } catch {
    logoBytesCache.set(trimmedUrl, null);
    return null;
  }
}

/**
 * Injects ESC/POS GS v 0 logo bytes right after ESC @ (0x1B 0x40) if not already present.
 */
export function injectEscposLogoIntoBillBytes(
  billBytes: Uint8Array,
  logoBytes: Uint8Array
): Uint8Array {
  // Skip if GS v 0 (0x1D 0x76 0x30) is already present
  for (let i = 0; i < billBytes.length - 2; i++) {
    if (billBytes[i] === 0x1d && billBytes[i + 1] === 0x76 && billBytes[i + 2] === 0x30) {
      return billBytes;
    }
  }

  // Insert right after ESC @ (0x1B 0x40) if present at start
  const insertAt = billBytes.length >= 2 && billBytes[0] === 0x1b && billBytes[1] === 0x40 ? 2 : 0;
  const combined = new Uint8Array(billBytes.length + logoBytes.length);
  combined.set(billBytes.slice(0, insertAt), 0);
  combined.set(logoBytes, insertAt);
  combined.set(billBytes.slice(insertAt), insertAt + logoBytes.length);
  return combined;
}

