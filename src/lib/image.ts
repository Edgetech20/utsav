import sharp from "sharp";

/** Photo for the web: fits 1600 px, WebP q80, EXIF rotation applied (a 2.7 MB phone PNG → ~150 KB). */
export function webPhoto(buf: Buffer) {
  return sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}
