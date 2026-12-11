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

/** A PDF really is a PDF: check the first bytes, not just the name. */
function looksLike(contentType: string, head: Buffer): boolean {
  if (contentType === "application/pdf") return head.subarray(0, 5).toString("latin1") === "%PDF-";
  if (contentType === "image/png") return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === "image/jpeg") return head[0] === 0xff && head[1] === 0xd8;
  if (contentType === "image/webp") return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
  // Office files are zip archives.
  if (contentType.startsWith("application/vnd.openxmlformats")) return head[0] === 0x50 && head[1] === 0x4b;
  return false;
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
  if (!types.includes(file.type)) {
    throw new UploadError(`That file type is not accepted. Upload a ${rule.label}.`);
  }
  const body = Buffer.from(await file.arrayBuffer());
  if (!looksLike(file.type, body.subarray(0, 16))) {
    throw new UploadError(`That file does not look like a ${rule.label}.`);
  }

  const filename = safeName(file.name);
  const key = `${input.siteId ?? "platform"}/${input.purpose}/${randomUUID()}/${filename}`;
  await fileStore().put(key, body, file.type);

  const db = input.db ?? platformDb();
  const rows = await db
    .insert(schema.files)
    .values({
      siteId: input.siteId,
      storageKey: key,
      filename,
      contentType: file.type,
      sizeBytes: file.size,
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

/** The address a public file is served from, on any host. */
export function publicFilePath(file: Pick<FileRecord, "id" | "filename">): string {
  return `/files/${file.id}/${encodeURIComponent(file.filename)}`;
}
