import localFont from "next/font/local";

/*
 * The type, kept in this repository rather than fetched from Google Fonts at
 * build time. The files are the ones Google Fonts serves to Chrome on Windows
 * and Linux, which is what the design files load, so the site and the
 * drawings set every line with the same letters on every machine (Google
 * sends a different, unhinted file to a Mac). The build needs no network.
 *
 * Like Google's own stylesheet, each language range is its own file, so a
 * browser downloads only the ranges a page uses. Only the Latin range is
 * preloaded. Every range shares one family name, which must be the name of
 * the first range's constant: the font loader names the family in the CSS
 * variable after that constant.
 */


// Open Sans comes in the weights the design files ask Google Fonts for. One
// variable file serves them all, as on Google's own stylesheet. The font
// loader reads these options as written, so they are spelled out in full.

const OpenSans = localFont({
  src: [
    { path: "./fonts/open-sans-normal-latin.woff2", weight: "400", style: "normal" },
    { path: "./fonts/open-sans-italic-latin.woff2", weight: "400", style: "italic" },
    { path: "./fonts/open-sans-normal-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/open-sans-italic-latin.woff2", weight: "600", style: "italic" },
    { path: "./fonts/open-sans-normal-latin.woff2", weight: "700", style: "normal" },
    { path: "./fonts/open-sans-italic-latin.woff2", weight: "700", style: "italic" },
    { path: "./fonts/open-sans-normal-latin.woff2", weight: "800", style: "normal" },
    { path: "./fonts/open-sans-italic-latin.woff2", weight: "800", style: "italic" },
  ],
  variable: "--font-open-sans",
  display: "swap",
  declarations: [
    { prop: "font-family", value: "OpenSans" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

const OpenSansLatinExt = localFont({
  src: [
    { path: "./fonts/open-sans-normal-latin-ext.woff2", weight: "400", style: "normal" },
    { path: "./fonts/open-sans-italic-latin-ext.woff2", weight: "400", style: "italic" },
    { path: "./fonts/open-sans-normal-latin-ext.woff2", weight: "600", style: "normal" },
    { path: "./fonts/open-sans-italic-latin-ext.woff2", weight: "600", style: "italic" },
    { path: "./fonts/open-sans-normal-latin-ext.woff2", weight: "700", style: "normal" },
    { path: "./fonts/open-sans-italic-latin-ext.woff2", weight: "700", style: "italic" },
    { path: "./fonts/open-sans-normal-latin-ext.woff2", weight: "800", style: "normal" },
    { path: "./fonts/open-sans-italic-latin-ext.woff2", weight: "800", style: "italic" },
  ],
  variable: "--font-open-sans-latin-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "OpenSans" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

const OpenSansVietnamese = localFont({
  src: [
    { path: "./fonts/open-sans-normal-vietnamese.woff2", weight: "400", style: "normal" },
    { path: "./fonts/open-sans-italic-vietnamese.woff2", weight: "400", style: "italic" },
    { path: "./fonts/open-sans-normal-vietnamese.woff2", weight: "600", style: "normal" },
    { path: "./fonts/open-sans-italic-vietnamese.woff2", weight: "600", style: "italic" },
    { path: "./fonts/open-sans-normal-vietnamese.woff2", weight: "700", style: "normal" },
    { path: "./fonts/open-sans-italic-vietnamese.woff2", weight: "700", style: "italic" },
    { path: "./fonts/open-sans-normal-vietnamese.woff2", weight: "800", style: "normal" },
    { path: "./fonts/open-sans-italic-vietnamese.woff2", weight: "800", style: "italic" },
  ],
  variable: "--font-open-sans-vietnamese",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "OpenSans" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" },
  ],
});

/** Every page's text face. Its classes go on <html>; CSS reads var(--font-open-sans). */
export const openSans = { variable: [OpenSans.variable, OpenSansLatinExt.variable, OpenSansVietnamese.variable].join(" ") };

const Roboto = localFont({
  src: "./fonts/roboto-500-latin.woff2",
  weight: "500",
  variable: "--font-roboto",
  display: "swap",
  declarations: [
    { prop: "font-family", value: "Roboto" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

const RobotoLatinExt = localFont({
  src: "./fonts/roboto-500-latin-ext.woff2",
  weight: "500",
  variable: "--font-roboto-latin-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Roboto" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

const RobotoVietnamese = localFont({
  src: "./fonts/roboto-500-vietnamese.woff2",
  weight: "500",
  variable: "--font-roboto-vietnamese",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Roboto" },
    { prop: "font-stretch", value: "100%" },
    { prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" },
  ],
});

/** The video cards imitate the video site's own title bar, which is set in Roboto. CSS reads var(--font-roboto). */
export const roboto = { variable: [Roboto.variable, RobotoLatinExt.variable, RobotoVietnamese.variable].join(" ") };
