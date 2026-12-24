import Link from "next/link";
import type { AddOnCard } from "./rules";
import { pictureAlt } from "./rules";
import { AskButton } from "./AskButton";
import type { AccountView } from "@/server/billing";
import { AccountCard, AddOnOfferLine } from "./UpgradeCard";
import { EditIcon, ExternalIcon } from "./icons";
import { PageHeader } from "@/ui/DashboardShell";
import "./add-ons.css";

/** One add-on's picture, or the drawn placeholder until there is one. */
export function AddOnPicture({ card }: { card: Pick<AddOnCard, "name" | "pictureUrl"> }) {
  return (
    <div className="ao-pic">
      {card.pictureUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.pictureUrl} alt={pictureAlt(card.name)} />
      ) : (
        <div className="ao-slot">Picture of {card.name}</div>
      )}
    </div>
  );
}

/** One add-on's logo, or the drawn "Logo" box until there is one. It sits beside the name, so it says nothing more. */
export function AddOnLogo({ card }: { card: Pick<AddOnCard, "logoUrl"> }) {
  return (
    <div className="ao-logo">
      {card.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.logoUrl} alt="" />
      ) : (
        <div className="ao-slot" aria-hidden="true">
          Logo
        </div>
      )}
    </div>
  );
}

/** Dashboard, Add-ons. Design file: AddOns.dc.html. */
export function AddOnsScreen(props: { site: string; address: string; cards: AddOnCard[]; superAdmin: boolean; account: AccountView; said?: { ok: boolean; text: string } | null }) {
  return (
    <>
      <PageHeader
        kicker={props.address}
        title="Add-ons"
        action={
          props.superAdmin ? (
            <div className="ao-admin">
              <span className="ao-admin-label">Super admin only</span>
              <Link href="/admin/outreach#brands" className="btn">
                <EditIcon /> Edit add-ons
              </Link>
            </div>
          ) : undefined
        }
      />
      <AccountCard site={props.site} account={props.account} said={props.said} />
      <p className="ao-lead">Other tools from our group that work alongside your site. Each one is a separate service with its own site.</p>

      {props.cards.length === 0 ? (
        <section className="card ao-empty" aria-label="Add-ons">
          <p className="prose" style={{ margin: 0 }}>
            No add-ons are available right now.
          </p>
        </section>
      ) : (
        <div className="ao-grid">
          {props.cards.map((card) => (
            <article key={card.id} className="ao-card" data-add-on={card.name}>
              <AddOnPicture card={card} />
              <div className="ao-body">
                <div className="ao-title">
                  <AddOnLogo card={card} />
                  <h2 className="ao-name" id={`ao-${card.id}`}>
                    {card.name}
                  </h2>
                </div>
                <p className="ao-desc">{card.description}</p>
                <div className="ao-actions">
                  <a href={card.link} className="btn btn-primary" target="_blank" rel="noopener noreferrer">
                    Visit {card.host} <ExternalIcon />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <AskButton site={props.site} addOnId={card.id} describedBy={`ao-${card.id}`} />
                </div>
                <AddOnOfferLine site={props.site} addOnId={card.id} name={card.name} offer={props.account.addOns[card.id]} />
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
