import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { page } from "vitest/browser";

import DevelopersPage from "@/app/developers/page";
import "@/app/globals.css";
// The page imports this dynamically, which Vite would discover mid-test and answer by
// re-bundling with a second React. Imported here, it is bundled before the tests start.
import "./api-reference";

const SPEC = {
  openapi: "3.1.0",
  info: { title: "Test API", version: "1.0.0" },
  paths: {
    "/health": {
      get: {
        tags: ["health"],
        summary: "Health Check",
        responses: { "200": { description: "OK" } },
      },
    },
  },
};

beforeEach(() => {
  vi.spyOn(window, "fetch").mockImplementation(async () => Response.json(SPEC));
});
afterEach(() => vi.restoreAllMocks());

// 639 and 640 sit either side of `sm`, where the page's gutter changes.
it.each([320, 390, 639, 640])(
  "fits an operation in a %ipx screen without sideways scrolling",
  async (width) => {
    await page.viewport(width, 844);
    const { container } = render(<DevelopersPage />);

    const bar = await waitFor(
      () => {
        const element = container.querySelector(".operation-request");
        if (!element) throw new Error("Scalar has not rendered an operation");
        return element;
      },
      { timeout: 10_000 },
    );
    // Scalar's own stylesheet is in, or there is no fade to measure.
    expect(getComputedStyle(bar, "::before").position).toBe("absolute");

    const { scrollWidth, clientWidth } = document.documentElement;
    expect(scrollWidth).toBe(clientWidth);
  },
);
