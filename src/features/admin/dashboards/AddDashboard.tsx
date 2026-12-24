"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Sheet } from "@/features/admin/outreach/Sheet";
import { PlusIcon } from "@/features/add-ons/icons";
import { createDashboardAction } from "./actions";

/** "Add a dashboard": its name and who it is for. It waits, with nothing public, until there is something behind it. */
export function AddDashboard() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [pending, startTransition] = useTransition();
  const close = () => {
    setOpen(false);
    setErrors({});
    setProblem("");
  };
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
        <PlusIcon /> Add a dashboard
      </button>
      <Sheet open={open} title="Add a dashboard" onClose={close}>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            startTransition(async () => {
              const result = await createDashboardAction({ name: String(data.get("name") ?? ""), madeFor: String(data.get("madeFor") ?? "") });
              if (result.ok) {
                close();
                router.push(`/admin/dashboards/${result.key}`);
              } else {
                setErrors(result.errors ?? {});
                setProblem(result.errors ? "" : result.message);
              }
            });
          }}
        >
          <p className="help">It holds its name and addresses for later. Visitors see nothing until it has a page.</p>
          <div className="db-fields">
            <div>
              <label className="lbl" htmlFor="db-new-name">
                Dashboard name
              </label>
              <input id="db-new-name" name="name" className="field" type="text" maxLength={60} required aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "db-new-name-error" : undefined} />
              {errors.name ? (
                <p className="form-error" id="db-new-name-error">
                  {errors.name}
                </p>
              ) : null}
            </div>
            <div>
              <label className="lbl" htmlFor="db-new-for">
                Made for
              </label>
              <input id="db-new-for" name="madeFor" className="field" type="text" maxLength={120} aria-invalid={errors.madeFor ? true : undefined} aria-describedby={errors.madeFor ? "db-new-for-error" : undefined} />
              {errors.madeFor ? (
                <p className="form-error" id="db-new-for-error">
                  {errors.madeFor}
                </p>
              ) : null}
            </div>
          </div>
          {problem ? (
            <div role="alert" className="notice notice-error">
              {problem}
            </div>
          ) : null}
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Adding" : "Add dashboard"}
            </button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
