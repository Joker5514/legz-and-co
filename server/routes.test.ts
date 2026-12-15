import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Regression: checkout and the Square redirect navigate to
// /order-confirmation/:id, but App.tsx only registered the bare
// /order-confirmation route, so paying customers landed on NotFound.
describe("order confirmation route", () => {
  const app = readFileSync(
    join(process.cwd(), "client/src/App.tsx"),
    "utf8",
  );

  it("registers the parameterized confirmation route checkout navigates to", () => {
    expect(app).toContain('path={"/order-confirmation/:id"}');
  });

  it("keeps the bare confirmation route", () => {
    expect(app).toContain('path={"/order-confirmation"}');
  });
});
