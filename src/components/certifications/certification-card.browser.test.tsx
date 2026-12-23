import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import type { Certification } from "@/lib/api/certifications";
import { CertificationCard } from "./certification-card";

// Load-bearing: without the stylesheet nothing is a grid or `nowrap`, and the
// number and date would sit apart however long the number is.
import "@/app/globals.css";

// The text's own extent: a `nowrap` value runs out of its box, which keeps the
// column's width, so the element's rectangle never shows the overlap.
function textBox(text: string) {
  const range = document.createRange();
  range.selectNodeContents(screen.getByText(text));
  return range.getBoundingClientRect();
}

const certification = (number: string): Certification => ({
  uuid: "cert-1",
  agency: "ssi",
  name: "Master Diver",
  user_uuid: "user-1",
  created_at: "2026-01-01T00:00:00+00:00",
  certification_number: number,
  certified_on: "2024-10-27",
});

// The narrowest a card gets on /certifications: CERTIFICATION_CARD_GRID's 20rem.
describe("CertificationCard", () => {
  it.each([
    "DE24-222-137",
    "700342A730456089",
    "700342A73045608933",
    "700342A7304560893347",
  ])("keeps the number %s clear of the date beside it", (number) => {
    render(
      <ul style={{ width: "20rem" }}>
        <CertificationCard
          certification={certification(number)}
          onView={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
          isDeleting={false}
        />
      </ul>,
    );
    const value = textBox(number);
    const date = textBox("Oct 27, 2024");

    expect(value.width).toBeGreaterThan(0);
    expect(value.right).toBeLessThanOrEqual(date.left);
    // Shrunk to fit, not broken over lines, up to SSI's twenty characters.
    expect(value.height).toBeLessThan(date.height * 1.5);
  });
});
