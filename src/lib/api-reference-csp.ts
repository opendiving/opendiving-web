/**
 * The two `<style>` elements Scalar renders on `/developers`, as CSP hash sources.
 *
 * Neither carries the nonce: Scalar renders its theme through Vue with no nonce
 * option, and `@scalar/use-toasts` adds its stylesheet when its toaster mounts,
 * taking a nonce only from a `<meta property="csp-nonce">` this app does not render.
 * A hash allows that exact text and nothing else, so it widens `style-src` by two
 * known stylesheets rather than by a source anything could use.
 *
 * Each is fixed by the pinned Scalar version and by the configuration in
 * `components/developers/api-reference.tsx` - the default theme, `withDefaultFonts`
 * off, no `customCss`. `api-reference-csp.test.ts` recomputes both from
 * `node_modules`, so an upgrade that changes either fails there rather than in a
 * diver's console.
 */
export const API_REFERENCE_STYLE_HASHES = [
  // Scalar's theme, `@scalar/themes`' `getThemeStyles` with fonts off.
  "'sha256-UJ/OXwmK0FRaUNx6TP7A2UmJa/yW+fshl/tMF+bkz/I='",
  // The toast stylesheet, from `@scalar/use-toasts`' `ScalarToasts`.
  "'sha256-ytSamNPzOlbJsnmUoo+8XnXhh8AegKmK+A4AC8qsrI0='",
];
