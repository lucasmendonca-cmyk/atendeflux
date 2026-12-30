import { describe, expect, it } from "vitest";
import { parseLogoDataUrl } from "./server";

describe("parseLogoDataUrl", () => {
  const png = "data:image/png;base64," + Buffer.from("fakepng").toString("base64");

  it("accepts png/jpeg/webp/svg data URLs", () => {
    expect(parseLogoDataUrl(png)?.mime).toBe("image/png");
    expect(parseLogoDataUrl(png.replace("png", "svg+xml"))?.mime).toBe("image/svg+xml");
  });

  it("rejects other types and junk", () => {
    expect(parseLogoDataUrl(png.replace("png", "gif"))).toBeNull();
    expect(parseLogoDataUrl("https://x/logo.png")).toBeNull();
    expect(parseLogoDataUrl("data:image/png;base64,")).toBeNull();
  });

  it("rejects logos over 512 KB", () => {
    const big = "data:image/png;base64," + Buffer.alloc(513 * 1024).toString("base64");
    expect(parseLogoDataUrl(big)).toBeNull();
  });
});
