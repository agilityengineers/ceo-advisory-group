import { beforeEach, describe, expect, it } from "vitest";
import { saveLink, saveUpload, UploadError } from "@/server/files";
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
