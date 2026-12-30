import { loadLogoBytes } from "@/lib/brand/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const logo = await loadLogoBytes();
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(logo.bytes as BodyInit, {
    headers: {
      "Content-Type": logo.mime,
      // URL carries ?v=<updated_at>, so a new logo gets a new URL.
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      // SVGs can carry script; never let one run as a document.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
