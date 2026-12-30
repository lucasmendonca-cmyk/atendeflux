/**
 * Single source of truth for the color-theme catalog.
 *
 * The CSS variables themselves live in `src/app/globals.css` under
 * `html[data-theme="..."]` blocks — that file is the one we paste
 * theme tokens into. This module only carries the metadata the UI
 * (settings picker, no-flash boot script) needs.
 *
 * Adding a new theme is a two-step change:
 *   1. Append the new `html[data-theme="<id>"]` block in globals.css
 *      with every token from an existing theme (use sage as the
 *      shape reference, dark block + light-mode override).
 *   2. Add an entry below. The order here drives the picker grid.
 */

export const THEME_IDS = [
  "sage",
  "petrol",
  "emerald",
  "cobalt",
  "amber",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = "sage";

export const STORAGE_KEY = "wacrm.theme";

/**
 * MODE — the light/dark dimension, orthogonal to the accent theme.
 *
 * The CSS variables live in `src/app/globals.css` under
 * `html[data-mode="..."]` blocks (neutral surfaces only). Applied
 * at runtime via `document.documentElement.dataset.mode`. Dark is
 * the historical default and stays the app's identity; light is the
 * opt-in eye-strain-friendly alternative.
 *
 * Persisted under its own localStorage key so it composes freely
 * with the accent choice (you can run Violet-light or Violet-dark).
 */
export const MODES = ["light", "dark"] as const;

export type Mode = (typeof MODES)[number];

export const DEFAULT_MODE: Mode = "dark";

export const MODE_STORAGE_KEY = "wacrm.mode";

export function isMode(value: unknown): value is Mode {
  return (
    typeof value === "string" && (MODES as ReadonlyArray<string>).includes(value)
  );
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  /**
   * Static swatch color for the picker chip. Hard-coded so the boot
   * script / picker cards don't need a getComputedStyle round trip
   * before the page settles. Must mirror `--primary` of the same
   * theme in globals.css.
   */
  swatch: string;
}

export const THEMES: ReadonlyArray<ThemeMeta> = [
  {
    id: "sage",
    name: "Sage",
    tagline: "Soft green-grey — calm and easy on the eyes.",
    swatch: "oklch(0.62 0.07 150)",
  },
  {
    id: "petrol",
    name: "Petrol blue",
    tagline: "Deep teal-blue — sober and professional.",
    swatch: "oklch(0.58 0.09 215)",
  },
  {
    id: "emerald",
    name: "Emerald",
    tagline: "Growth-coded, nods at messaging without copying WhatsApp green.",
    swatch: "oklch(0.62 0.16 162)",
  },
  {
    id: "cobalt",
    name: "Cobalt",
    tagline: "Clean B2B-SaaS blue — calm and product-y.",
    swatch: "oklch(0.6 0.2 254)",
  },
  {
    id: "amber",
    name: "Amber",
    tagline: "Warm and friendly — feels good for SMB teams.",
    swatch: "oklch(0.7 0.16 65)",
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return (
    typeof value === "string" &&
    (THEME_IDS as ReadonlyArray<string>).includes(value)
  );
}

/**
 * FONT SIZE — scales the root font-size (everything in rem follows).
 * Applied as `document.documentElement.style.fontSize` by the boot
 * script and the ThemeProvider; persisted per device.
 */
export const FONT_SIZES = ["sm", "md", "lg", "xl"] as const;

export type FontSize = (typeof FONT_SIZES)[number];

export const DEFAULT_FONT_SIZE: FontSize = "md";

export const FONT_SIZE_STORAGE_KEY = "wacrm.fontSize";

export const FONT_SIZE_SCALE: Record<FontSize, string> = {
  sm: "90%",
  md: "100%",
  lg: "112.5%",
  xl: "125%",
};

export function isFontSize(value: unknown): value is FontSize {
  return (
    typeof value === "string" &&
    (FONT_SIZES as ReadonlyArray<string>).includes(value)
  );
}
