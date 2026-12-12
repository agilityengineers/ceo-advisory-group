// Serves the design files, so a built screen can be measured against the drawing.
//
// The drawings load Open Sans and Roboto from Google Fonts. Google sends
// different files to different browsers, and a machine's font settings change
// how each one is drawn, so here the drawings get the very files the app ships
// (src/ui/fonts), declared the way Google's stylesheet declares them. Nothing
// is fetched from outside, and both sides set every line with the same letters.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const root = path.resolve("design");
const fonts = path.resolve("src/ui/fonts");
const port = Number(process.argv[2] ?? 3101);
const types = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2" };

// Google's own ranges, in the order its stylesheet lists them (the last wins where they overlap).
const RANGES = [
  ["vietnamese", "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB"],
  ["latin-ext", "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"],
  ["latin", "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"],
];

/** The stylesheet Google would send for a css2 address, pointing at the app's own files. */
function fontStylesheet(search) {
  const faces = [];
  for (const family of new URLSearchParams(search).getAll("family")) {
    const [name, axes = "wght@400"] = family.split(":");
    const [keys, values] = axes.split("@");
    const columns = keys.split(",");
    for (const tuple of values.split(";")) {
      const value = Object.fromEntries(tuple.split(",").map((part, index) => [columns[index], part]));
      const italic = value.ital === "1";
      for (const [subset, range] of RANGES) {
        const file =
          name === "Open Sans" ? `open-sans-${italic ? "italic" : "normal"}-${subset}.woff2` : name === "Roboto" ? `roboto-500-${subset}.woff2` : null;
        if (!file) throw new Error(`No local copy of ${name}`);
        faces.push(
          `@font-face{font-family:'${name}';font-style:${italic ? "italic" : "normal"};font-weight:${value.wght ?? "400"};font-stretch:100%;` +
            `font-display:swap;src:url(/__fonts/${file}) format('woff2');unicode-range:${range};}`,
        );
      }
    }
  }
  return faces.join("\n");
}

createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  if (url.pathname === "/__fonts/css2") {
    response.writeHead(200, { "Content-Type": "text/css" }).end(fontStylesheet(url.search));
    return;
  }
  const base = url.pathname.startsWith("/__fonts/") ? fonts : root;
  const file = path.resolve(base, "." + decodeURIComponent(url.pathname.replace(/^\/__fonts/, "")));
  if (!file.startsWith(base + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end("Not found");
    return;
  }
  const type = types[path.extname(file)] ?? "application/octet-stream";
  if (type === "text/html") {
    const html = readFileSync(file, "utf8").replaceAll("https://fonts.googleapis.com/css2?", "/__fonts/css2?");
    response.writeHead(200, { "Content-Type": type }).end(html);
    return;
  }
  response.writeHead(200, { "Content-Type": type });
  createReadStream(file).pipe(response);
}).listen(port, "127.0.0.1");
