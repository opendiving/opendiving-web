import { createHash } from "node:crypto";
import { getThemeStyles } from "@scalar/themes";
import { ScalarToasts } from "@scalar/use-toasts";
import { describe, expect, it } from "vitest";
import { createApp } from "vue";

import { API_REFERENCE_STYLE_HASHES } from "./api-reference-csp";

function hashSource(css: string): string {
  return `'sha256-${createHash("sha256").update(css, "utf8").digest("base64")}'`;
}

describe("API_REFERENCE_STYLE_HASHES", () => {
  it("allows the theme Scalar renders for the reference's configuration", () => {
    // Scalar's own composition: `customCss` (none), a newline, then the theme.
    const css = `\n${getThemeStyles(undefined, { fonts: false })}`.replace(
      /<\/style/gi,
      "<\\/style",
    );

    expect(API_REFERENCE_STYLE_HASHES).toContain(hashSource(css));
  });

  it("allows every stylesheet Scalar's toaster adds", () => {
    const container = document.body.appendChild(document.createElement("div"));
    const app = createApp(ScalarToasts);
    app.mount(container);
    const styles = [...document.querySelectorAll("style")];
    app.unmount();
    container.remove();

    expect(styles).not.toHaveLength(0);
    for (const style of styles) {
      expect(API_REFERENCE_STYLE_HASHES).toContain(
        hashSource(style.textContent),
      );
    }
  });
});
