import { brandMark } from "@/lib/brandMark";

// Install icons for the volunteer app (/app.webmanifest): /app-icon/192, /app-icon/512. Square; launchers apply their own mask.
export async function GET(_req: Request, { params }: { params: Promise<{ px: string }> }) {
  const px = Number((await params).px);
  if (px !== 192 && px !== 512) return new Response("Not found", { status: 404 });
  const img = await brandMark(px, false);
  img.headers.set("Cache-Control", "public, max-age=86400");
  return img;
}
