import "server-only";
import { randomUUID } from "node:crypto";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";
import { fileStore } from "@/server/services/storage";

/**
 * Upload rules, per kind of file. Sizes are the limits agreed in the build
 * proposal; the logo limit is the one printed on the Front page screen.
 */
export const UPLOAD_RULES = {
  program_pdf: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf"], label: "PDF" },
  profile_photo: {
    maxBytes: 5 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  logo: { maxBytes: 1 * 1024 * 1024, types: ["image/png"], label: "PNG image" },
  banner: {
    maxBytes: 10 * 1024 * 1024,
    types: ["image/jpeg", "image/png"],
    label: "JPG or PNG image",
  },
  section_image: {
    maxBytes: 10 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  /** Photos from a meeting, shown with the recap on a speaker page. */
  meeting_photo: {
    maxBytes: 10 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  /** Photos from an event, shown with its recap. */
  event_photo: {
    maxBytes: 10 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  /** An event partner's logo. */
  partner_logo: {
    maxBytes: 2 * 1024 * 1024,
    types: ["image/png", "image/jpeg", "image/webp"],
    label: "PNG, JPG or WebP image",
  },
  /** An add-on's logo, on every chair's Add-ons page. */
  addon_logo: {
    maxBytes: 2 * 1024 * 1024,
    types: ["image/png", "image/jpeg", "image/webp"],
    label: "PNG, JPG or WebP image",
  },
  /** An add-on's picture of its website, on every chair's Add-ons page. */
  addon_picture: {
    maxBytes: 5 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  /** A picture behind one of the dark sections of a dashboard's landing page. */
  dashboard_picture: {
    maxBytes: 10 * 1024 * 1024,
    types: ["image/jpeg", "image/png"],
    label: "JPG or PNG image",
  },
  /** The picture shown when a dashboard's address is shared. */
  dashboard_share_picture: {
    maxBytes: 5 * 1024 * 1024,
    types: ["image/jpeg", "image/png"],
    label: "JPG or PNG image",
  },
  /** A video's picture, copied from the video site when the video is added. */
  video_thumbnail: {
    maxBytes: 2 * 1024 * 1024,
    types: ["image/jpeg", "image/png", "image/webp"],
    label: "JPG, PNG or WebP image",
  },
  resource: {
    maxBytes: 25 * 1024 * 1024,
    types: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    label: "PDF, PowerPoint, Word or Excel file",
  },
} as const;

export type UploadPurpose = keyof typeof UPLOAD_RULES;

export class UploadError extends Error {}

export function megabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

const OFFICE_TYPES: Record<string, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/**
 * What a file really is, from its first bytes. The browser's word for it,
 * and the file's name, are what the person's computer guessed; neither
 * decides. Office files are zip archives inside, so for those the name
 * says which of the three it is. Anything else (SVG, HTML, scripts) is
 * nothing this platform stores.
 */
export function sniffContentType(head: Buffer, filename: string): string | null {
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    return OFFICE_TYPES[filename.toLowerCase().split(".").pop() ?? ""] ?? null;
  }
  return null;
}

function safeName(name: string): string {
  const cleaned = name.replace(/[^\w.\- ]+/g, "").replace(/\s+/g, "-").slice(-120);
  return cleaned || "file";
}

export type FileRecord = typeof schema.files.$inferSelect;

export async function saveUpload(input: {
  siteId: string | null;
  purpose: UploadPurpose;
  file: File;
  visibility?: "public" | "private";
  uploadedByUserId: string | null;
  db?: Db | SiteTx;
}): Promise<FileRecord> {
  const rule = UPLOAD_RULES[input.purpose];
  const { file } = input;
  if (!file || file.size === 0) throw new UploadError("Choose a file to upload.");
  if (file.size > rule.maxBytes) {
    throw new UploadError(`That file is too large. The limit is ${megabytes(rule.maxBytes)}.`);
  }
  const types: readonly string[] = rule.types;
  const body = Buffer.from(await file.arrayBuffer());
  // The limit holds on what arrived, whatever the browser said its size was.
  if (body.length > rule.maxBytes) {
    throw new UploadError(`That file is too large. The limit is ${megabytes(rule.maxBytes)}.`);
  }
  const contentType = sniffContentType(body.subarray(0, 16), file.name);
  if (!contentType || !types.includes(contentType)) {
    throw new UploadError(
      types.includes(file.type) ? `That file does not look like a ${rule.label}.` : `That file type is not accepted. Upload a ${rule.label}.`,
    );
  }

  const filename = safeName(file.name);
  const key = `${input.siteId ?? "platform"}/${input.purpose}/${randomUUID()}/${filename}`;
  await fileStore().put(key, body, contentType, {
    contentDisposition: fileDisposition({ filename, contentType }),
  });

  const db = input.db ?? platformDb();
  const rows = await db
    .insert(schema.files)
    .values({
      siteId: input.siteId,
      storageKey: key,
      filename,
      contentType,
      sizeBytes: body.length,
      visibility: input.visibility ?? "public",
      purpose: input.purpose,
      uploadedByUserId: input.uploadedByUserId,
    })
    .returning();
  return rows[0];
}

/** Keeps a file as a link to where it already lives, such as Google Drive. */
export async function saveLink(input: {
  siteId: string | null;
  purpose: UploadPurpose;
  url: string;
  filename: string;
  contentType: string;
  uploadedByUserId: string | null;
  db?: Db | SiteTx;
}): Promise<FileRecord> {
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    throw new UploadError("Enter the full link, starting with https://");
  }
  if (parsed.protocol !== "https:") throw new UploadError("The link must start with https://");
  const db = input.db ?? platformDb();
  const rows = await db
    .insert(schema.files)
    .values({
      siteId: input.siteId,
      sourceUrl: parsed.toString(),
      filename: safeName(input.filename),
      contentType: input.contentType,
      sizeBytes: 0,
      visibility: "public",
      purpose: input.purpose,
      uploadedByUserId: input.uploadedByUserId,
    })
    .returning();
  return rows[0];
}

/** How long a presigned URL for a public file stays valid (1 hour). */
export const PUBLIC_SIGNED_URL_SECONDS = 3600;
/** How long a browser may cache a 302 redirect to a public presigned URL (50 min, safely under the 1h expiry). */
export const PUBLIC_REDIRECT_CACHE_SECONDS = 3000;
/** How long a presigned URL for a private file stays valid (5 minutes). */
export const PRIVATE_SIGNED_URL_SECONDS = 300;

/** Pictures and PDFs open in the browser; anything else is saved, never shown. */
export function fileDisposition(file: Pick<FileRecord, "filename" | "contentType">): string {
  const opens = file.contentType.startsWith("image/") || file.contentType === "application/pdf";
  const plain = file.filename.replace(/[^\w.\- ]+/g, "") || "file";
  return `${opens ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`;
}

/**
 * A stored file's answer: when backed by an S3-compatible bucket (such as
 * Cloudflare R2), responds with a 302 redirect to a presigned GET URL so
 * bytes stream directly from the bucket while keeping it private. When backed
 * by local disk (development / tests), streams the bytes directly with strict
 * headers. A private file is sent only by a route that has checked who may have it.
 */
export async function fileResponse(file: FileRecord, access: "public" | "private"): Promise<Response | null> {
  if (!file.storageKey) return null;
  const contentDisposition = fileDisposition(file);
  const expiresIn = access === "public" ? PUBLIC_SIGNED_URL_SECONDS : PRIVATE_SIGNED_URL_SECONDS;
  const signed = await fileStore().signedUrl(file.storageKey, expiresIn, {
    contentType: file.contentType,
    disposition: contentDisposition,
  });
  if (signed) {
    const headers = new Headers({
      Location: signed,
      "Cache-Control":
        access === "public" ? `public, max-age=${PUBLIC_REDIRECT_CACHE_SECONDS}` : "private, no-store",
      "Referrer-Policy": "no-referrer",
    });
    if (access === "private") headers.set("X-Robots-Tag", "noindex");
    return new Response(null, { status: 302, headers });
  }

  const cache = access === "public" ? "public, max-age=3600" : "private, no-store";
  const { stream, size } = await fileStore().read(file.storageKey);
  const headers = new Headers({
    "Content-Type": file.contentType,
    "Content-Disposition": contentDisposition,
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  });
  // Opened on its own, a picture or a download can run nothing and load
  // nothing. A PDF is left out: a sandbox would stop the browser's own viewer.
  if (file.contentType !== "application/pdf") {
    headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  }
  if (access === "private") headers.set("X-Robots-Tag", "noindex");
  if (size !== undefined) headers.set("Content-Length", String(size));
  return new Response(stream, { headers });
}

/** The address a public file is served from, on any host. */
export function publicFilePath(file: Pick<FileRecord, "id" | "filename">): string {
  return `/files/${file.id}/${encodeURIComponent(file.filename)}`;
}
