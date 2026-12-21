"use client";

import { Switch } from "@/ui/Switch";
import { setAccessAction, setFullAccessAction } from "./actions";

export type AssistantAccessRow = {
  kind: "member" | "invitation";
  id: string;
  name: string;
  email: string;
  /** Each screen that is switched on for the site, and whether this assistant has it. */
  screens: { capability: string; label: string; on: boolean }[];
  /** An assistant the super admin gave Full access: every screen, keys and other assistants' access. */
  fullAccess: boolean;
  /** The super admin, signed in as themselves, may switch Full access for this person. */
  mayGrantFullAccess: boolean;
};

/**
 * What each assistant can use: one row of switches per assistant, one
 * switch per dashboard screen. Shown to a chair, a co-chair, the super
 * admin and an assistant with Full access. Full access, above the
 * screens, is the super admin's switch alone.
 */
export function AssistantAccess({ slug, assistants }: { slug: string; assistants: AssistantAccessRow[] }) {
  return (
    <div className="access-list">
      {assistants.map((assistant) => (
        <div key={`${assistant.kind}:${assistant.id}`} className="access-person" role="group" aria-label={`Screens ${assistant.name} can use`}>
          <div className="access-who">
            <div className="row-title break-all">{assistant.name}</div>
            {assistant.email !== assistant.name ? <div className="cell-text break-all">{assistant.email}</div> : null}
          </div>
          {assistant.mayGrantFullAccess || assistant.fullAccess ? (
            <div className="access-full">
              <div className="access-item">
                <span aria-hidden="true">Full access</span>
                <Switch
                  label={`Full access for ${assistant.name}`}
                  checked={assistant.fullAccess}
                  disabled={!assistant.mayGrantFullAccess}
                  onChange={(next) => setFullAccessAction(slug, assistant.id, next)}
                />
              </div>
              <p className="help">
                {assistant.fullAccess
                  ? `${assistant.name} can do everything a chair does here, including keys and other assistants' access. They stay an assistant: never shown on a page or in a group.`
                  : "Everything a chair does here, including keys, without becoming a chair. Only the super admin can switch this."}
              </p>
            </div>
          ) : null}
          <div className="access-switches">
            {assistant.screens.map((screen) => (
              <div key={screen.capability} className="access-item">
                <span aria-hidden="true">{screen.label}</span>
                <Switch
                  label={`${screen.label} for ${assistant.name}`}
                  checked={assistant.fullAccess || screen.on}
                  disabled={assistant.fullAccess}
                  onChange={(next) => setAccessAction(slug, assistant.kind, assistant.id, screen.capability, next)}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
