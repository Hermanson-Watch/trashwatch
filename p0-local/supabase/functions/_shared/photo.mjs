export const PHOTO_LIMIT = 1572864;

// The codec is supplied by the caller so this validation also runs outside the Edge runtime.
export function cleanJpeg(bytes, codec) {
  const decoded = codec.decode(bytes, {
    useTArray: true,
    maxResolutionInMP: 3,
    maxMemoryUsageInMB: 48,
    tolerantDecoding: false,
  });
  if (!decoded.width || !decoded.height || Math.max(decoded.width, decoded.height) > 1600) {
    throw new Error("Ungültige Bildabmessungen.");
  }
  // Pass pixel data alone. The decoder may expose metadata alongside the pixels.
  return codec.encode({ data: decoded.data, width: decoded.width, height: decoded.height }, 78).data;
}
