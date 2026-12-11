"use client";

import { Switch } from "@/ui/Switch";
import { setAccessAction } from "./actions";

export type AssistantAccessRow = {
  kind: "member" | "invitation";
  id: string;
  name: string;
  email: string;
  /** Each screen that is switched on for the site, and whether this assistant has it. */
  screens: { capability: string; label: string; on: boolean }[];
};

/**
 * What each assistant can use: one row of switches per assistant, one
 * switch per dashboard screen. Shown to a chair, a co-chair and the super
 * admin only.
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
          <div className="access-switches">
            {assistant.screens.map((screen) => (
              <div key={screen.capability} className="access-item">
                <span aria-hidden="true">{screen.label}</span>
                <Switch
                  label={`${screen.label} for ${assistant.name}`}
                  checked={screen.on}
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
