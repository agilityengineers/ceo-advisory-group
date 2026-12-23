import "server-only";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { createRequest, loadPublicForm } from "@/server/dashboard-invitations";
import { announceRequest } from "@/server/dashboard-notices";
import { findDashboardByHost } from "@/server/dashboards";
import { logError } from "@/server/log";
import { stripPort } from "@/server/tenancy/host";
import { readRequest, type RequestValues } from "./invitation";

/**
 * "Request an invitation", as a visitor sends it. The dashboard comes from
 * the address the visitor is on, never from a field, and every value is
 * checked here. It takes the host and the visitor's address so it can be
 * tested without a request; the server action only reads the headers.
 */
export type RequestFormState = { status: "idle" | "error" | "sent"; message?: string; errors?: Record<string, string>; values?: RequestValues };

const CLOSED = "This form is not open right now. Please try again later.";

export async function submitInvitationRequest(host: string, address: string, formData: FormData, now: Date = new Date()): Promise<RequestFormState> {
  try {
    const found = await findDashboardByHost(host);
    if (!found?.isMain || !found.dashboard.enabled) return { status: "error", message: CLOSED };
    // A robot gets the answer a person would, and nothing is written down.
    if (honeypotTripped(formData)) return { status: "sent" };
    const { questions } = await loadPublicForm(found.dashboard.id);
    const read = readRequest(questions, formData);
    if (!read.ok) return { status: "error", message: "Your request was not sent yet. Check the fields marked below.", errors: read.errors, values: read.values };
    if (!(await allowPublicForm({ siteId: null, form: "dashboard_invitation", address, now }))) return { status: "error", message: TOO_MANY, values: valuesOf(formData) };
    const arrivedOn = stripPort(host);
    await createRequest({ dashboardId: found.dashboard.id, fixed: read.fixed, answers: read.answers, arrivedOn, now });
    await announceRequest(found.dashboard.id, { ...read.fixed, answers: read.answers, arrivedOn });
    return { status: "sent" };
  } catch (error) {
    logError("An invitation request failed", error);
    return { status: "error", message: "Something went wrong and nothing was sent. Please try again.", values: valuesOf(formData) };
  }
}

/** Everything typed, to fill the form again. */
function valuesOf(formData: FormData): RequestValues {
  const values: RequestValues = {};
  for (const name of new Set(formData.keys())) {
    if (/^(name|company|email|phone|q-[0-9a-f-]{36}(-other)?)$/.test(name)) values[name] = formData.getAll(name).flatMap((value) => (typeof value === "string" ? [value.slice(0, 2000)] : []));
  }
  return values;
}
