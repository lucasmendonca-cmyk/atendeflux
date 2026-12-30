import { describe, expect, it } from "vitest";
import { applyNavOrder, moveHref } from "./nav-order";

const items = ["/a", "/b", "/c", "/d"].map((href) => ({ href }));

describe("applyNavOrder", () => {
  it("keeps default order without a saved one", () => {
    expect(applyNavOrder(items, null).map((i) => i.href)).toEqual(["/a", "/b", "/c", "/d"]);
  });
  it("applies saved order, drops unknown and appends new items", () => {
    expect(applyNavOrder(items, ["/c", "/x", "/a"]).map((i) => i.href)).toEqual(["/c", "/a", "/b", "/d"]);
  });
});

describe("moveHref", () => {
  const order = ["/a", "/b", "/c", "/d"];
  it("moves down after the target", () => {
    expect(moveHref(order, "/a", "/c")).toEqual(["/b", "/c", "/a", "/d"]);
  });
  it("moves up before the target", () => {
    expect(moveHref(order, "/d", "/b")).toEqual(["/a", "/d", "/b", "/c"]);
  });
  it("no-op on same item", () => {
    expect(moveHref(order, "/b", "/b")).toEqual(order);
  });
});
