import { beforeEach, describe, expect, it } from "vitest";
import { fileResponse, saveLink, saveUpload, sniffContentType, UploadError } from "@/server/files";
import { fileStore } from "@/server/services/storage";
import { resetDatabase } from "./helpers";

const pdf = (bytes: number, name = "overview.pdf", type = "application/pdf") => {
  const body = Buffer.alloc(bytes, 0x20);
  body.write("%PDF-1.7\n");
  return new File([body], name, { type });
};

describe("uploads", () => {
  beforeEach(resetDatabase);

  it("stores a real PDF and records it", async () => {
    const record = await saveUpload({
      siteId: null,
      purpose: "program_pdf",
      file: pdf(2048, "One Sheet (CE) 2025.pdf"),
      uploadedByUserId: null,
    });
    expect(record.filename).toBe("One-Sheet-CE-2025.pdf");
    expect(record.visibility).toBe("public");
    expect(record.storageKey).toMatch(/^platform\/program_pdf\//);
    const stored = await fileStore().read(record.storageKey!);
    expect(stored.size).toBe(2048);
    await stored.stream.cancel();
  });

  it("refuses a file over the limit", async () => {
    await expect(
      saveUpload({ siteId: null, purpose: "program_pdf", file: pdf(10 * 1024 * 1024 + 1), uploadedByUserId: null }),
    ).rejects.toThrow(/too large.*10 MB/);
  });

  it("refuses the wrong kind of file, and a file that only claims to be a PDF", async () => {
    const image = new File([Buffer.from([0x89, 0x50, 0x4e, 0x47])], "logo.png", { type: "image/png" });
    await expect(
      saveUpload({ siteId: null, purpose: "program_pdf", file: image, uploadedByUserId: null }),
    ).rejects.toThrow(UploadError);

    const fake = new File([Buffer.from("<html><script>alert(1)</script></html>")], "overview.pdf", {
      type: "application/pdf",
    });
    await expect(
      saveUpload({ siteId: null, purpose: "program_pdf", file: fake, uploadedByUserId: null }),
    ).rejects.toThrow(/does not look like/);
  });

  it("keeps a file as a link, https only", async () => {
    const link = await saveLink({
      siteId: null,
      purpose: "program_pdf",
      url: "https://drive.google.com/file/d/abc123/view",
      filename: "Chief-Executive-overview.pdf",
      contentType: "application/pdf",
      uploadedByUserId: null,
    });
    expect(link.sourceUrl).toBe("https://drive.google.com/file/d/abc123/view");
    expect(link.storageKey).toBeNull();

    for (const bad of ["http://example.com/a.pdf", "javascript:alert(1)", "not a link"]) {
      await expect(
        saveLink({
          siteId: null,
          purpose: "program_pdf",
          url: bad,
          filename: "x.pdf",
          contentType: "application/pdf",
          uploadedByUserId: null,
        }),
      ).rejects.toThrow(UploadError);
    }
  });
});

describe("what a file is, from its bytes", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);
  const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

  it("knows each kind the platform keeps, whatever the name says", () => {
    expect(sniffContentType(Buffer.from("%PDF-1.7\n"), "notes.txt")).toBe("application/pdf");
    expect(sniffContentType(PNG, "photo.jpg")).toBe("image/png");
    expect(sniffContentType(JPEG, "photo.png")).toBe("image/jpeg");
    expect(sniffContentType(WEBP, "photo")).toBe("image/webp");
    // Office files are zip archives inside: the name tells the three apart, and nothing else.
    expect(sniffContentType(ZIP, "Deck.PPTX")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(sniffContentType(ZIP, "notes.docx")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(sniffContentType(ZIP, "sums.xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(sniffContentType(ZIP, "archive.zip")).toBeNull();
  });

  it("knows nothing that could run in a browser", () => {
    for (const [body, name] of [
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "logo.svg"],
      ["<!doctype html><script>alert(1)</script>", "page.html"],
      ["<?xml version='1.0'?><svg/>", "logo.png"],
      ["alert(1)", "slides.pdf"],
    ]) {
      expect(sniffContentType(Buffer.from(body), name), name).toBeNull();
    }
  });

  beforeEach(resetDatabase);

  it("stores the type the bytes show, not the one the browser sent", async () => {
    const png = new File([PNG], "logo.png", { type: "application/octet-stream" });
    const record = await saveUpload({ siteId: null, purpose: "logo", file: png, uploadedByUserId: null });
    expect(record.contentType).toBe("image/png");
  });

  it("refuses SVG and HTML whatever they claim to be", async () => {
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], "logo.png", { type: "image/png" });
    await expect(saveUpload({ siteId: null, purpose: "logo", file: svg, uploadedByUserId: null })).rejects.toThrow(/does not look like a PNG image/);
    const svgAsSvg = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
    await expect(saveUpload({ siteId: null, purpose: "profile_photo", file: svgAsSvg, uploadedByUserId: null })).rejects.toThrow(/type is not accepted/);
    const html = new File(["<html><body>hi</body></html>"], "slides.pptx", {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });
    await expect(saveUpload({ siteId: null, purpose: "resource", file: html, uploadedByUserId: null })).rejects.toThrow(UploadError);
  });

  it("holds the limit on what arrived, not on the size the browser reported", async () => {
    const big = pdf(1024 * 1024 + 1, "logo.png", "image/png");
    Object.defineProperty(big, "size", { value: 10 });
    await expect(saveUpload({ siteId: null, purpose: "logo", file: big, uploadedByUserId: null })).rejects.toThrow(/too large.*1 MB/);
  });
});

describe("how a stored file is sent", () => {
  beforeEach(resetDatabase);

  it("sends its own type, never to be guessed, and a picture can run nothing", async () => {
    const png = new File([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])], "Team photo.png", { type: "image/png" });
    const record = await saveUpload({ siteId: null, purpose: "profile_photo", file: png, uploadedByUserId: null });
    const response = (await fileResponse(record, "public"))!;
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe(`inline; filename="Team-photo.png"; filename*=UTF-8''Team-photo.png`);
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    await response.body?.cancel();
  });

  it("hands an Office file over as a download, and keeps a private file out of every cache", async () => {
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
    const file = new File([zip], "Session slides.pptx", { type: "" });
    const record = await saveUpload({ siteId: null, purpose: "resource", file, visibility: "private", uploadedByUserId: null });
    const response = (await fileResponse(record, "private"))!;
    expect(response.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="Session-slides.pptx"/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    await response.body?.cancel();
  });
});
