import { buildId } from "@/lib/buildId";

// The volunteer app compares this with the build it was loaded from, to offer "Update" after a deploy.
export function GET() {
  return Response.json({ v: buildId() }, { headers: { "Cache-Control": "no-store" } });
}
