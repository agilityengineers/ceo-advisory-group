"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { MAX_GROUPS, type LinkTarget } from "@/features/chair-page/rules";
import type { GroupView, ProgramOption } from "@/features/chair-page/store";
import { genericGroupName } from "@/features/groups/rules";
import { saveGroupsAction } from "./actions";
import { IDLE, SelectField, StepActions, StepMessage, TextField } from "./parts";

type Row = {
  /** Stays with the row while it is on screen, saved or not. */
  key: string;
  id?: string;
  /** Private: Vistage's name or number for the group. */
  internalName: string;
  /** What visitors read. Empty means the generic wording. */
  publicName: string;
  /** A program's id, or "custom" for a type the chair types. */
  type: string;
  customType: string;
  description: string;
  linksTo: LinkTarget;
};

const CUSTOM = "custom";

/**
 * "Your groups": one card per group, the same fields as the group editor
 * on the Chair page screen. The whole list is sent, in order.
 */
export function GroupsStep(props: { slug: string; groups: GroupView[]; groupTypes: ProgramOption[]; back: string | null; skip: string | null }) {
  const [state, formAction, pending] = useActionState(saveGroupsAction.bind(null, props.slug), IDLE);
  const errors = state.errors ?? {};
  const firstType = props.groupTypes[0]?.id ?? CUSTOM;
  const made = useRef(0);
  const blank = (): Row => ({ key: `new-${(made.current += 1)}`, internalName: "", publicName: "", type: firstType, customType: "", description: "", linksTo: firstType === "ta" ? "advisors" : "meeting" });
  const [rows, setRows] = useState<Row[]>(() =>
    props.groups.length > 0
      ? props.groups.map((group) => ({
          key: group.id,
          id: group.id,
          internalName: group.internalName,
          publicName: group.publicName,
          type: group.programId ?? CUSTOM,
          customType: group.customType,
          description: group.description,
          linksTo: group.linksTo,
        }))
      : // A chair setting up for their first group starts with one empty card.
        [{ key: "new-0", internalName: "", publicName: "", type: firstType, customType: "", description: "", linksTo: firstType === "ta" ? "advisors" : "meeting" }],
  );
  const groupsById = new Map(props.groups.map((group) => [group.id, group]));
  const change = (key: string, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  // An empty card is not a group: a chair who adds one by mistake is not asked to fill it in.
  // A group already saved is always sent, so one whose fields were cleared is not quietly removed.
  const filled = rows.filter((row) => row.id || row.internalName.trim() || row.publicName.trim() || row.description.trim() || row.customType.trim());
  const data = JSON.stringify({
    groups: filled.map((row) => ({
      ...(row.id ? { id: row.id } : {}),
      internalName: row.internalName,
      publicName: row.publicName,
      // Get started asks no city, no state and no "Led by": a stored group keeps its own, a new one is led by every chair.
      city: groupsById.get(row.id ?? "")?.city ?? "",
      state: groupsById.get(row.id ?? "")?.state ?? "",
      programId: row.type === CUSTOM ? null : row.type,
      customType: row.type === CUSTOM ? row.customType : "",
      description: row.description,
      linksTo: row.linksTo,
    })),
  });
  // A message for one group is named by its place among the groups sent, so the cards as they were sent are
  // remembered: a card removed or filled in afterwards must not move a message on to its neighbour.
  const [sentKeys, setSentKeys] = useState<string[]>([]);
  const errorFor = (row: Row, field?: string) => {
    const index = sentKeys.indexOf(row.key);
    if (index < 0) return undefined;
    return field ? errors[`groups.${index}.${field}`] : errors[`groups.${index}`];
  };

  // Adding or removing a card moves the keyboard's place with it, and says what happened.
  const [moved, setMoved] = useState<{ to: string; said: string } | null>(null);
  useEffect(() => {
    if (moved) document.getElementById(moved.to)?.focus();
  }, [moved]);
  const add = () => {
    const row = blank();
    setRows((current) => [...current, row]);
    setMoved({ to: `gs-g-${row.key}-internal`, said: "A group was added." });
  };
  const remove = (row: Row, label: string) => {
    setRows((current) => current.filter((other) => other.key !== row.key));
    setMoved({ to: "gs-g-add", said: `${label} was removed from the list. It is kept until you save this step.` });
  };

  return (
    <form action={formAction} className="gs-form" noValidate onSubmit={() => setSentKeys(filled.map((row) => row.key))}>
      <StepMessage state={state} />
      <input type="hidden" name="data" value={data} />
      <p role="status" className="sr-only">
        {moved?.said ?? ""}
      </p>

      {rows.map((row, index) => {
        const label = row.internalName.trim() || row.publicName.trim() || `Group ${index + 1}`;
        const typeName = row.type === CUSTOM ? row.customType : (props.groupTypes.find((type) => type.id === row.type)?.short ?? "");
        return (
          <section key={row.key} className="gs-item" aria-labelledby={`gs-g-${row.key}-h`}>
            <div className="gs-item-head">
              <h3 className="gs-item-title" id={`gs-g-${row.key}-h`}>
                {label}
              </h3>
              {rows.length > 1 ? (
                <button type="button" className="btn btn-small" aria-label={`Remove ${label}`} onClick={() => remove(row, label)}>
                  Remove
                </button>
              ) : null}
            </div>
            <div className="fields">
              <TextField
                id={`gs-g-${row.key}-internal`}
                label="Vistage group name or number"
                value={row.internalName}
                onChange={(internalName) => change(row.key, { internalName })}
                maxLength={120}
                placeholder="For example: TA 01533"
                help="Private. It shows only on your dashboard."
                error={errorFor(row, "internalName")}
              />
              <TextField
                id={`gs-g-${row.key}-public`}
                label="Name visitors see"
                value={row.publicName}
                onChange={(publicName) => change(row.key, { publicName })}
                maxLength={120}
                placeholder="For example: Alpharetta Trusted Advisors"
                help={`Left empty, pages say "${genericGroupName(typeName)}".`}
                error={errorFor(row, "publicName")}
              />
              <SelectField
                id={`gs-g-${row.key}-type`}
                label="Type"
                value={row.type}
                // A Trusted Advisor group usually points at the Trusted Advisors page, as on the Chair page screen.
                onChange={(type) => change(row.key, { type, linksTo: type === "ta" ? "advisors" : "meeting" })}
                options={[...props.groupTypes.map((type) => ({ value: type.id, label: type.short })), { value: CUSTOM, label: "Another type" }]}
                // A type the chair types is missing from the box below, not from this list.
                error={row.type === CUSTOM ? undefined : errorFor(row)}
              />
              {row.type === CUSTOM ? (
                <TextField
                  id={`gs-g-${row.key}-custom`}
                  label="Type name"
                  value={row.customType}
                  onChange={(customType) => change(row.key, { customType })}
                  maxLength={60}
                  wide
                  error={errorFor(row, "customType") ?? errorFor(row)}
                />
              ) : null}
              <div className="wide">
                <label className="lbl" htmlFor={`gs-g-${row.key}-about`}>
                  Who this group is for and when it meets
                </label>
                <textarea
                  id={`gs-g-${row.key}-about`}
                  className="field"
                  rows={2}
                  maxLength={300}
                  style={{ resize: "vertical" }}
                  placeholder="For example: CEOs of companies with $5M or more in revenue. Second Tuesday of each month."
                  value={row.description}
                  onChange={(event) => change(row.key, { description: event.target.value })}
                  aria-invalid={errorFor(row, "description") ? true : undefined}
                  aria-describedby={errorFor(row, "description") ? `gs-g-${row.key}-about-error` : undefined}
                />
                {errorFor(row, "description") ? (
                  <p className="form-error" id={`gs-g-${row.key}-about-error`}>
                    {errorFor(row, "description")}
                  </p>
                ) : null}
              </div>
            </div>
          </section>
        );
      })}

      {errors.groups ? <p className="form-error">{errors.groups}</p> : null}
      <div className="gs-add">
        <button type="button" id="gs-g-add" className="btn" disabled={rows.length >= MAX_GROUPS} onClick={add}>
          Add another group
        </button>
      </div>

      <StepActions back={props.back} skip={props.skip} pending={pending} />
    </form>
  );
}
