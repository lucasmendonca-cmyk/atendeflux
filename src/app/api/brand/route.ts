import { NextResponse } from "next/server";
import { loadBrand } from "@/lib/brand/server";

export const dynamic = "force-dynamic";

// Public on purpose: the login page shows the brand before sign-in.
export async function GET() {
  const brand = await loadBrand();
  return NextResponse.json(brand, {
    headers: { "Cache-Control": "no-store" },
  });
}
