/**
 * One-time script to copy files uploaded to local disk before Cloudflare R2 /
 * S3 storage was configured into the bucket using the exact same object keys.
 *
 * Usage:
 *   npm run storage:migrate-local -- --dry-run
 *   npm run storage:migrate-local
 *   npm run storage:migrate-local -- --force
 */
import { config } from "dotenv";

// Match scripts/migrate.ts: load local env files if present; real Secrets win.
config({ path: [".env.local", ".env"], quiet: true });

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { fileDisposition, sniffContentType } from "../src/server/files";

async function walk(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

async function existsInBucket(client: S3Client, bucket: string, key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata?.httpStatusCode;
    const name = (error as { name?: string }).name;
    if (status === 404 || name === "NotFound" || name === "NoSuchKey") return false;
    throw error;
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const force = args.has("--force");

  const bucket = process.env.STORAGE_BUCKET?.trim();
  const region = process.env.STORAGE_REGION?.trim() || "auto";
  const endpoint = process.env.STORAGE_ENDPOINT?.trim() || undefined;
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY?.trim();
  const localDir = path.resolve(process.env.STORAGE_LOCAL_DIR?.trim() || ".data/files");

  const missing: string[] = [];
  if (!bucket) missing.push("STORAGE_BUCKET");
  if (!accessKeyId) missing.push("STORAGE_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("STORAGE_SECRET_ACCESS_KEY");
  if (region === "auto" && !endpoint) missing.push("STORAGE_ENDPOINT");
  if (missing.length > 0) {
    throw new Error(`Missing required storage environment variables: ${missing.join(", ")}`);
  }

  const localFiles = await walk(localDir);
  if (localFiles.length === 0) {
    console.log(`No local files found under ${localDir}. Nothing to migrate.`);
    return;
  }

  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
  });

  console.log(
    `Found ${localFiles.length} local file(s) in ${localDir}${dryRun ? " (dry run — nothing will be uploaded)" : ""}.`,
  );

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const fullPath of localFiles) {
    const relativeKey = path.relative(localDir, fullPath).split(path.sep).join("/");
    const filename = path.basename(fullPath);

    try {
      const body = await readFile(fullPath);
      const contentType = sniffContentType(body.subarray(0, 16), filename) ?? "application/octet-stream";
      const contentDisposition = fileDisposition({ filename, contentType });

      if (dryRun) {
        console.log(`[dry-run] would upload ${relativeKey} (${body.length} bytes, ${contentType})`);
        uploaded++;
        continue;
      }

      if (!force && (await existsInBucket(client, bucket!, relativeKey))) {
        console.log(`[skip] already exists in bucket: ${relativeKey}`);
        skipped++;
        continue;
      }

      await client.send(
        new PutObjectCommand({
          Bucket: bucket!,
          Key: relativeKey,
          Body: body,
          ContentType: contentType,
          ContentDisposition: contentDisposition,
        }),
      );
      console.log(`[uploaded] ${relativeKey} (${body.length} bytes, ${contentType})`);
      uploaded++;
    } catch (error) {
      failed++;
      console.error(`[failed] ${relativeKey}:`, error instanceof Error ? error.message : error);
    }
  }

  console.log(`Done. Uploaded: ${uploaded}, skipped: ${skipped}, failed: ${failed}.`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error("Local file migration failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
