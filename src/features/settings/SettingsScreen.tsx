"use client";

import { useRouter } from "next/navigation";
import { useActionState, type ReactNode } from "react";
import type { SiteDomainView } from "@/server/domains";
import type { EmailSettingsView } from "@/server/email-settings";
import type { MoreDomainsView } from "@/server/more-domains";
import { saveSettingsAction, type SettingsState } from "./actions";
import { DomainCard } from "./DomainCard";
import { EmailCard } from "./EmailCard";
import { MoreDomainsCard } from "./MoreDomainsCard";
import { ProfileCard } from "./ProfileCard";
import type { ChairOption, ProfileView } from "./queries";
import "./settings.css";

const idle: SettingsState = { ok: true };
const FORM_ID = "settings-form";

/**
 * Profile & integrations: the heading with its one "Save changes" button,
 * and the three parts that button saves. The cards beside them (set-up
 * steps, integrations, sign-in) arrive ready-made in `side`.
 */
export function SettingsScreen(props: {
  slug: string;
  /** The site's address, shown above the title. */
  kicker: string;
  rootDomain: string;
  chairs: ChairOption[];
  /** True when there is more than one profile the viewer could be editing. */
  showChairSelect: boolean;
  profile: ProfileView | null;
  chairPageHref: string | null;
  domain: SiteDomainView;
  /** False for a free account: it has no address or domain of its own, so the Domain card is left out. */
  ownDomain: boolean;
  /** The second and third domain. Null while nothing about them is switched on for the site. */
  moreDomains: MoreDomainsView | null;
  cnameTarget: string;
  cloudflare: "off" | "not_connected" | "connected";
  email: EmailSettingsView;
  side: ReactNode;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(saveSettingsAction.bind(null, props.slug), idle);
  // After a clean save the cards start again from what was stored.
  const version = `${props.profile?.memberId ?? "none"}:${state.savedAt ?? 0}`;

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.kicker}</div>
          <h1 className="page-title">Profile &amp; integrations</h1>
        </div>
        <div className="head-actions">
          {props.showChairSelect && props.profile ? (
            <select
              aria-label="Chair you are editing"
              className="field"
              style={{ width: "auto" }}
              value={props.profile.memberId}
              onChange={(event) => router.push(`/dashboard/${props.slug}/profile?chair=${event.target.value}`)}
            >
              {props.chairs.map((chair) => (
                <option key={chair.memberId} value={chair.memberId}>
                  {chair.name}
                </option>
              ))}
            </select>
          ) : null}
          <button type="submit" form={FORM_ID} className="btn btn-primary" disabled={pending}>
            {pending ? "Saving" : "Save changes"}
          </button>
        </div>
      </header>
      <p className="page-lead" style={{ marginTop: 8 }}>
        Start here when you first sign in. Fill in your profile, connect your domain and choose how your email is
        sent. You can change any of it later.
      </p>
      <div
        role={state.message && !state.ok ? "alert" : "status"}
        className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}
      >
        {state.message ?? ""}
      </div>

      <div className="cols">
        <form id={FORM_ID} action={formAction} className="col col-main" noValidate>
          <ProfileCard key={`p:${version}`} profile={props.profile} chairPageHref={props.chairPageHref} errors={state.errors} />
          {props.ownDomain ? (
            <DomainCard
              key={`d:${version}`}
              slug={props.slug}
              rootDomain={props.rootDomain}
              domain={props.domain}
              cnameTarget={props.cnameTarget}
              cloudflare={props.cloudflare}
              error={state.errors?.domain}
            />
          ) : (
            <section className="card" aria-labelledby="addr-h">
              <h2 className="h2" id="addr-h">
                Your address
              </h2>
              <p className="help">
                An address of your own, and your own domain, come with a full account. <a href={`/dashboard/${props.slug}/add-ons`}>Ask about upgrading on Add-ons</a>.
              </p>
            </section>
          )}
          {props.ownDomain && props.moreDomains ? <MoreDomainsCard slug={props.slug} view={props.moreDomains} cloudflare={props.cloudflare === "connected"} /> : null}
          <EmailCard key={`e:${version}`} slug={props.slug} email={props.email} errors={state.errors} />
        </form>
        <div className="col col-side">{props.side}</div>
      </div>
    </>
  );
}
