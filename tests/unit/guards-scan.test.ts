import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Every way into the server starts with its check.
 *
 * This reads the code itself, with the TypeScript checker, so a new action
 * or page that forgets its guard fails here before anyone can call it. For
 * each exported server action, and each page behind sign-in, it finds the
 * first thing the function waits on (the first call that returns a
 * promise), following calls into helpers in the same file. That must be
 * one of the guards. Work that cannot wait (checking the shape of what was
 * sent) may come before it; nothing that reads or writes may.
 */

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");

/** The checks an action may start with. */
const ACTION_GUARDS = new Set([
  "assertSiteAccess",
  "assertSuperAdmin",
  "assertEventAccess",
  "assertAdvisorAccess",
  // A member of the site, for the few actions that work before their feature is on ("Ask to be verified").
  "assertSiteContext",
]);

/** The checks a page behind sign-in may start with. */
const PAGE_GUARDS = new Set(["requireSiteAccess", "requireSuperAdmin", "requireEventAccess", "requireAdvisorAccess"]);

/** Where the guards live: a function of the same name from anywhere else does not count. */
const GUARD_MODULES = ["src/server/auth/guards.ts", "src/server/auth/event-access.ts", "src/server/auth/advisor-access.ts"];

/**
 * Forms anyone can send, and the speaker's own page (which a code, not a
 * sign-in, opens). Each only reads the request and hands over to the module
 * that holds its rules and every check: the site from the host, the hidden
 * robot field, the limit per address, the token or the code.
 */
const PUBLIC_FORMS: Record<string, { handsOverTo: string[]; actions: string[] }> = {
  "src/features/meetings/public-actions.ts": { handsOverTo: ["./requests"], actions: ["requestSeatAction"] },
  "src/features/events/public-actions.ts": { handsOverTo: ["./requests"], actions: ["signUpAction"] },
  "src/features/interview/actions.ts": { handsOverTo: ["./requests"], actions: ["requestInterviewAction"] },
  "src/features/advisors/public-actions.ts": { handsOverTo: ["./requests"], actions: ["introAction"] },
  "src/features/speakers/public-actions.ts": {
    handsOverTo: ["./requests", "./self"],
    actions: ["speakerRequestAction", "enterCodeAction", "saveSelfAction", "uploadSelfFileAction"],
  },
  "src/features/admin/outreach/public-actions.ts": { handsOverTo: ["./requests"], actions: ["joinAction", "feedbackAction", "unsubscribeAction"] },
  "src/features/dashboard-landing/actions.ts": { handsOverTo: ["./requests"], actions: ["requestInvitationAction"] },
  "src/features/invite/public-actions.ts": { handsOverTo: ["./requests"], actions: ["signUpTicketAction", "newLinkAction", "signUpFailedAction"] },
};

/** Actions any signed-in person takes for themselves, on an invitation sent to their own email. */
const OWN_INVITATION_ACTIONS: Record<string, string[]> = {
  "src/features/events/actions.ts": ["acceptCoHostAction", "declineCoHostAction"],
};
const OWN_INVITATION_GUARDS = new Set(["assertSignedIn"]);

/**
 * Ending "View as": the one action that asks who is really signed in,
 * because every other check sees the person the super admin is viewing as.
 */
const STOP_VIEW_AS_ACTIONS: Record<string, string[]> = {
  "src/features/admin/people/actions.ts": ["stopViewingAsAction"],
};
const STOP_VIEW_AS_GUARDS = new Set(["assertSuperAdminSelf"]);

/** Reading the request itself is not work. */
const REQUEST_READERS = new Set(["headers", "cookies"]);

/** Addresses behind sign-in, and the pages there that open before it on purpose. */
const SIGNED_IN_PREFIXES = ["dashboard", "admin", "preview", "co-host", "advisor"];
const PAGES_BEFORE_SIGN_IN: Record<string, string> = {
  "advisor/sign-in/[[...rest]]": "the advisor's own sign-in",
  "advisor/accept-invitation/[site]": "where an advisor's invitation is accepted, before they have an account",
};
/** Entry pages that only send a signed-in person on to their own screens. */
const ENTRY_PAGES: Record<string, Set<string>> = {
  admin: new Set(["requireViewer"]),
  dashboard: new Set(["requireViewer"]),
  "co-host": new Set(["requireViewer"]),
  advisor: new Set(["requireViewer"]),
};

function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, found);
    else if (/\.tsx?$/.test(name)) found.push(full);
  }
  return found;
}

const relative = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

let program: ts.Program;
let checker: ts.TypeChecker;

beforeAll(() => {
  const config = ts.getParsedCommandLineOfConfigFile(path.join(ROOT, "tsconfig.json"), {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  });
  if (!config) throw new Error("tsconfig.json could not be read");
  program = ts.createProgram({ rootNames: config.fileNames, options: { ...config.options, noEmit: true } });
  checker = program.getTypeChecker();
}, 120_000);

function source(file: string): ts.SourceFile {
  const found = program.getSourceFile(file);
  if (!found) throw new Error(`${relative(file)} is not part of the program`);
  return found;
}

function hasDirective(file: ts.SourceFile, directive: string): boolean {
  const first = file.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === directive;
}

type Fn = ts.FunctionLikeDeclaration & { body?: ts.Node };

/** The function a name refers to, if it is declared in this file. */
function localFunction(symbol: ts.Symbol | undefined, file: ts.SourceFile): Fn | null {
  const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  if (!declaration || declaration.getSourceFile() !== file) return null;
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (ts.isVariableDeclaration(declaration) && declaration.initializer && (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))) {
    return declaration.initializer;
  }
  return null;
}

/** Where an imported name comes from, as written in the import. */
function importedFrom(symbol: ts.Symbol | undefined): { module: string; name: string; file: string | null } | null {
  const declaration = symbol?.declarations?.[0];
  if (!symbol || !declaration || !ts.isImportSpecifier(declaration)) return null;
  const specifier = (declaration.parent.parent.parent.moduleSpecifier as ts.StringLiteral).text;
  const target = checker.getAliasedSymbol(symbol);
  const targetFile = target.declarations?.[0]?.getSourceFile().fileName;
  return { module: specifier, name: (declaration.propertyName ?? declaration.name).text, file: targetFile ? relative(targetFile) : null };
}

function returnsPromise(call: ts.CallExpression): boolean {
  const type = checker.getTypeAtLocation(call);
  return !!type.getProperty("then");
}

type Step = { kind: "guard"; name: string } | { kind: "read"; name: string } | { kind: "handover"; module: string; name: string } | { kind: "work"; what: string };

/**
 * The calls that wait, in the order they appear, leaving aside functions
 * written inside (a callback runs when the code it is handed to says).
 * A call to a helper in the same file is followed into the helper.
 */
function waits(fn: Fn, file: ts.SourceFile, seen = new Set<ts.Node>()): Step[] {
  if (!fn.body || seen.has(fn)) return [];
  seen.add(fn);
  const steps: Step[] = [];
  const visit = (node: ts.Node) => {
    if (node !== fn.body && ts.isFunctionLike(node)) return;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const symbol = ts.isIdentifier(callee) ? checker.getSymbolAtLocation(callee) : undefined;
      const helper = localFunction(symbol, file);
      if (helper) {
        // Its arguments are worked out first, then the helper runs.
        node.arguments.forEach(visit);
        steps.push(...waits(helper, file, seen));
        return;
      }
      if (returnsPromise(node)) {
        const from = importedFrom(symbol);
        const name = ts.isIdentifier(callee) ? callee.text : callee.getText(file);
        if (from && GUARD_MODULES.includes(from.file ?? "")) steps.push({ kind: "guard", name: from.name });
        else if (from && REQUEST_READERS.has(from.name) && from.module === "next/headers") steps.push({ kind: "read", name: from.name });
        else if (from && from.module.startsWith("./")) steps.push({ kind: "handover", module: from.module, name: from.name });
        else steps.push({ kind: "work", what: name.replace(/\s+/g, " ").slice(0, 60) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(fn.body);
  return steps;
}

/** Each exported function of a file, by name. */
function exportedFunctions(file: ts.SourceFile): Map<string, Fn> {
  const found = new Map<string, Fn>();
  for (const statement of file.statements) {
    const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const isDefault = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (!exported) continue;
    if (ts.isFunctionDeclaration(statement)) found.set(isDefault ? "default" : (statement.name?.text ?? "default"), statement);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const fn = localFunction(checker.getSymbolAtLocation(declaration.name), file);
        if (fn && ts.isIdentifier(declaration.name)) found.set(declaration.name.text, fn);
      }
    }
  }
  return found;
}

const describeStep = (step: Step | undefined) =>
  !step ? "nothing" : step.kind === "work" ? `${step.what}()` : step.kind === "handover" ? `${step.name}() from ${step.module}` : `${step.name}()`;

function actionFiles(): ts.SourceFile[] {
  return walk(SRC)
    .map(source)
    .filter((file) => hasDirective(file, "use server"));
}

describe("every server action starts with its check", () => {
  it("finds the actions to check", () => {
    const count = actionFiles().reduce((total, file) => total + exportedFunctions(file).size, 0);
    // A scan that finds nothing proves nothing.
    expect(count).toBeGreaterThan(100);
  });

  it("asks who is calling before it reads or changes anything", () => {
    const problems: string[] = [];
    for (const file of actionFiles()) {
      const name = relative(file.fileName);
      const publicForm = PUBLIC_FORMS[name];
      for (const [action, fn] of exportedFunctions(file)) {
        const steps = waits(fn, file);
        const where = `${name}: ${action}`;
        if (publicForm?.actions.includes(action)) {
          // Reads the request, then hands over; it does no work of its own.
          const own = steps.filter((step) => step.kind !== "read" && !(step.kind === "handover" && publicForm.handsOverTo.includes(step.module)));
          if (own.length > 0) problems.push(`${where} is a public form but does work itself: ${describeStep(own[0])}`);
          if (!steps.some((step) => step.kind === "handover")) problems.push(`${where} is a public form but hands over to nothing`);
          continue;
        }
        const first = steps[0];
        const guards = OWN_INVITATION_ACTIONS[name]?.includes(action)
          ? OWN_INVITATION_GUARDS
          : STOP_VIEW_AS_ACTIONS[name]?.includes(action)
            ? STOP_VIEW_AS_GUARDS
            : ACTION_GUARDS;
        if (first?.kind !== "guard" || !guards.has(first.name)) problems.push(`${where} starts with ${describeStep(first)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("lists only public forms that exist", () => {
    for (const [name, form] of Object.entries(PUBLIC_FORMS)) {
      const file = source(path.join(ROOT, name));
      expect(hasDirective(file, "use server"), name).toBe(true);
      expect([...exportedFunctions(file).keys()].sort(), name).toEqual([...form.actions].sort());
    }
  });

  it("lets only the action that ends View as ask who is really signed in", () => {
    const callers: string[] = [];
    for (const file of walk(SRC).map(source)) {
      const name = relative(file.fileName);
      if (GUARD_MODULES.includes(name) || name === "src/server/auth/viewer.ts") continue;
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["assertSuperAdminSelf", "getSignedInViewer"].includes(node.expression.text)) {
          callers.push(`${name}: ${node.expression.text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(callers).toEqual(["src/features/admin/people/actions.ts: assertSuperAdminSelf"]);
  });

  it("keeps every action in a file of its own, never inside a component", () => {
    const inline: string[] = [];
    for (const file of walk(SRC).map(source)) {
      const visit = (node: ts.Node) => {
        const body = ts.isFunctionLike(node) ? (node as Fn).body : undefined;
        if (body && ts.isBlock(body)) {
          const first = body.statements[0];
          if (first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use server") {
            inline.push(relative(file.fileName));
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(inline).toEqual([]);
  });
});

describe("every page behind sign-in starts with its check", () => {
  const APP = path.join(SRC, "app", "(app)");

  function pages() {
    return walk(APP)
      .filter((file) => path.basename(file) === "page.tsx")
      .map((file) => ({ file, route: relative(path.dirname(file)).replace("src/app/(app)/", "").replace("src/app/(app)", "") }))
      .filter(({ route }) => SIGNED_IN_PREFIXES.includes(route.split("/")[0]));
  }

  it("finds the pages to check", () => {
    expect(pages().length).toBeGreaterThan(35);
  });

  it("asks who is looking before it reads anything", () => {
    const problems: string[] = [];
    for (const { file, route } of pages()) {
      if (PAGES_BEFORE_SIGN_IN[route]) continue;
      const sourceFile = source(file);
      const page = exportedFunctions(sourceFile).get("default");
      if (!page) {
        problems.push(`${route} has no page function`);
        continue;
      }
      const first = waits(page, sourceFile)[0];
      const guards = ENTRY_PAGES[route] ?? PAGE_GUARDS;
      if (first?.kind !== "guard" || !guards.has(first.name)) problems.push(`${route} starts with ${describeStep(first)}`);
    }
    expect(problems).toEqual([]);
  });
});
