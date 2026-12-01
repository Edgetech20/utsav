// Minimal types for the bits of "qrcode" we use (package ships without types).
declare module "qrcode" {
  export function toDataURL(text: string, opts?: { margin?: number; width?: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H" }): Promise<string>;
  const QRCode: { toDataURL: typeof toDataURL };
  export default QRCode;
}
