import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { publicFilePath, saveLink, saveUpload, UploadError } from "@/server/files";

/**
 * The overview PDF for each program, as one site uses it: the site's own
 * file where the chair replaced one, else the default the super admin
 * uploaded.
 *
 * This lives in the server core because the defaults are platform files,
 * which a site's own door cannot see.
 */

export type ProgramPdf = {
  programId: string;
  programName: string;
  /** Null when the program has no overview yet. */
  file: {
    name: string;
    href: string;
    /** Kept as a link to where the file already lives, such as Google Drive. */
    isLink: boolean;
    /** True when the chair replaced the default with their own. */
    own: boolean;
  } | null;
};

export async function loadProgramPdfs(siteId: string): Promise<ProgramPdf[]> {
  const programs = await platformDb()
    .select({ id: schema.programs.id, name: schema.programs.name, defaultFile: schema.files })
    .from(schema.programs)
    .leftJoin(schema.files, eq(schema.files.id, schema.programs.defaultPdfFileId))
    .where(eq(schema.programs.hasProgram, true))
    .orderBy(asc(schema.programs.sort));
  const own = await siteDb(siteId, (tx) =>
    tx
      .select({ programId: schema.siteProgramPdfs.programId, file: schema.files })
      .from(schema.siteProgramPdfs)
      .innerJoin(schema.files, eq(schema.files.id, schema.siteProgramPdfs.fileId)),
  );
  const ownBy = new Map(own.map((row) => [row.programId, row.file]));
  return programs.map((program) => {
    const mine = ownBy.get(program.id);
    const file = mine ?? program.defaultFile;
    return {
      programId: program.id,
      programName: program.name,
      file:
        file && file.visibility === "public"
          ? { name: file.filename, href: publicFilePath(file), isLink: Boolean(file.sourceUrl), own: Boolean(mine) }
          : null,
    };
  });
}

/** Where "Download the program overview (PDF)" leads for one program on one site, or null when there is no file. */
export async function programPdfHref(siteId: string, programId: string): Promise<string | null> {
  return (await loadProgramPdfs(siteId)).find((row) => row.programId === programId)?.file?.href ?? null;
}

/**
 * "Replace a PDF": gives a site its own overview for one program, as an
 * uploaded PDF or a link to one. The default stays as it was for every
 * other site.
 */
export async function replaceSiteProgramPdf(input: {
  siteId: string;
  programId: string;
  file?: File | null;
  link?: string | null;
  actorUserId: string;
}): Promise<{ programName: string }> {
  const { siteId, programId, actorUserId } = input;
  return siteDb(siteId, async (tx) => {
    const program = (
      await tx
        .select({ id: schema.programs.id, name: schema.programs.name, short: schema.programs.short })
        .from(schema.programs)
        .where(and(eq(schema.programs.id, programId), eq(schema.programs.hasProgram, true)))
        .limit(1)
    )[0];
    if (!program) throw new UploadError("Choose a program.");

    let file;
    if (input.file && input.file.size > 0) {
      file = await saveUpload({ siteId, purpose: "program_pdf", file: input.file, uploadedByUserId: actorUserId, db: tx });
    } else if (input.link?.trim()) {
      file = await saveLink({
        siteId,
        purpose: "program_pdf",
        url: input.link.trim(),
        filename: `${program.short.replace(/\s+/g, "-")}-overview.pdf`,
        contentType: "application/pdf",
        uploadedByUserId: actorUserId,
        db: tx,
      });
    } else {
      throw new UploadError("Choose a PDF to upload, or paste a link to one.");
    }

    await tx
      .insert(schema.siteProgramPdfs)
      .values({ siteId, programId, fileId: file.id })
      .onConflictDoUpdate({
        target: [schema.siteProgramPdfs.siteId, schema.siteProgramPdfs.programId],
        set: { fileId: file.id, updatedAt: new Date() },
      });
    await recordAudit(
      {
        siteId,
        actorUserId,
        action: "program_pdf.replaced",
        targetType: "program",
        targetId: programId,
        metadata: { fileId: file.id, filename: file.filename, linked: Boolean(file.sourceUrl) },
      },
      tx,
    );
    return { programName: program.name };
  });
}

/** Goes back to the default overview for one program. */
export async function restoreDefaultProgramPdf(input: { siteId: string; programId: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx
      .delete(schema.siteProgramPdfs)
      .where(eq(schema.siteProgramPdfs.programId, input.programId))
      .returning({ programId: schema.siteProgramPdfs.programId });
    if (removed.length === 0) return;
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "program_pdf.default_restored", targetType: "program", targetId: input.programId },
      tx,
    );
  });
}
