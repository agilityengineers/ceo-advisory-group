import type { CSSProperties, ReactNode } from "react";
import { numberWord, SECTION_INFO, type LandingSection, type LandingStep, type LandingView } from "./settings";
import "./landing-page.css";

/* eslint-disable @next/next/no-img-element */

/**
 * A dashboard's landing page. Design files: DashboardLanding.dc.html, and
 * DashboardLandingPictures.dc.html for the same page with its pictures on.
 * Only the wording for chairs is approved, so that is the wording here.
 */
export function LandingPage({ view }: { view: LandingView }) {
  const parts: Record<LandingSection, () => ReactNode> = {
    features: () => <Features key="features" />,
    how: () => <HowItWorks key="how" />,
    domain: () => <YourDomain key="domain" picture={view.backgrounds.domain} />,
    suite: () => <Suite key="suite" view={view} />,
    invite: () => <Invitation key="invite" view={view} />,
  };
  return (
    <div className="dl" id="top">
      <main id="main">
        <section className="dl-hero" {...behind(view.backgrounds.hero)} aria-label={view.name}>
          <div className="dl-wrap">
            <Header view={view} />
            <div className="dl-hero-cols">
              <div className="dl-min">
                <p className="dl-badge">
                  <span className="dl-dot" />
                  {view.top.label}
                </p>
                <h1>{view.top.heading}</h1>
                <p className="dl-intro">{view.top.intro}</p>
                <div className="dl-hero-buttons">
                  <a className="dl-btn dl-gold" href="#invite">
                    Request an invitation
                  </a>
                  {view.sections.includes("features") ? (
                    <a className="dl-btn dl-outline" href="#features">
                      See what you get
                    </a>
                  ) : null}
                </div>
                <p className="dl-small">By invitation. No pricing page, no credit card.</p>
              </div>
              <Preview name={view.name} />
            </div>
          </div>
        </section>
        {view.sections.map((id) => parts[id]())}
      </main>
      <Footer view={view} />
    </div>
  );
}

/** The picture behind a dark section. Its blue tint is in the stylesheet, so no picture is ever shown without one. */
function behind(picture: string | null): { "data-picture"?: "true"; style?: CSSProperties } {
  return picture ? { "data-picture": "true", style: { "--dl-picture": `url("${picture}")` } as CSSProperties } : {};
}

function Logo({ size }: { size: number }) {
  return <img src="/brand/dashboard-logo-white.png" alt="" width={size} height={size} />;
}

function Header({ view }: { view: LandingView }) {
  const linked = view.sections.filter((id) => id !== "invite");
  return (
    <header className="dl-head">
      <a href="#top" className="dl-brand">
        <Logo size={46} />
        <span>{view.name}</span>
      </a>
      {linked.length > 0 ? (
        <nav className="dl-nav" aria-label="Main">
          {linked.map((id) => (
            <a key={id} href={`#${id}`}>
              {SECTION_INFO[id].name}
            </a>
          ))}
        </nav>
      ) : null}
      <div className="dl-head-side">
        <a href={view.links.signIn} className="dl-signin">
          Sign in
        </a>
        <a className="dl-btn dl-btn-small dl-gold" href="#invite">
          Request an invitation
        </a>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ the picture of the dashboard */

const Person = ({ first, second, lifted }: { first: number; second: number; lifted?: boolean }) => (
  <div className={lifted ? "dl-mock-person dl-mock-lifted" : "dl-mock-person"}>
    <div style={{ width: `${first}%` }} />
    <div style={{ width: `${second}%` }} />
  </div>
);

function Preview({ name }: { name: string }) {
  return (
    <div role="img" aria-label="A preview of the dashboard, open on Guests and leads" className="dl-mock">
      <div className="dl-mock-bar">
        <span>
          <span className="dl-mock-live" />
          app.your-domain.com
        </span>
      </div>
      <div className="dl-mock-cols">
        <div className="dl-mock-side">
          <div className="dl-mock-brand">
            <Logo size={24} />
            {name}
          </div>
          <div className="dl-mock-group">Set up your site</div>
          <div>Front page</div>
          <div>Chair page</div>
          <div className="dl-mock-group">Meetings &amp; events</div>
          <div>Group meeting pages</div>
          <div>Events</div>
          <div>Speakers</div>
          <div className="dl-mock-group">Grow your group</div>
          <div className="dl-mock-here">Guests &amp; leads</div>
          <div>Landing pages</div>
          <div>Trusted Advisors</div>
          <div>Add-ons</div>
        </div>
        <div className="dl-mock-main">
          <div className="dl-mock-title">
            <span>Guests &amp; leads</span>
            <span className="dl-mock-pill">Published</span>
          </div>
          <div className="dl-mock-board">
            <div>
              <span>New request</span>
              <Person first={72} second={50} />
              <Person first={58} second={66} />
              <Person first={64} second={40} />
            </div>
            <div>
              <span>Initial call</span>
              <Person first={66} second={54} />
              <Person first={60} second={70} lifted />
            </div>
            <div>
              <span>Invited to a meeting</span>
              <Person first={70} second={46} />
              <div className="dl-mock-drop" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ What you get */

function Icon({ children, size = 22, width = 2, className }: { children: ReactNode; size?: number; width?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const FEATURES: { name: string; text: string; icon: ReactNode }[] = [
  {
    name: "Your own site",
    text: "A front page in three looks. Edit a draft, preview it, then publish when you are ready.",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M8 14h8" />
      </>
    ),
  },
  {
    name: "Group meeting pages",
    text: "Pick the meeting type and the page builds itself. Guests ask for a seat and you decide.",
    icon: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </>
    ),
  },
  {
    name: "Events",
    text: "Sign-up with your approval, instant confirmation, or limited seats with a waitlist. Co-hosts welcome.",
    icon: (
      <>
        <path d="M4 9a2 2 0 0 0 0 6v3h16v-3a2 2 0 0 0 0-6V6H4z" />
        <path d="M14 6v12" />
      </>
    ),
  },
  {
    name: "Speaker pages",
    text: "One page per speaker, with video and resources you can keep for members only.",
    icon: (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </>
    ),
  },
  {
    name: "Guests & leads",
    text: "Every request lands on one board. Drag people from stage to stage, with stages you name.",
    icon: (
      <>
        <rect x="3" y="4" width="5" height="16" rx="1.5" />
        <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
        <rect x="16" y="4" width="5" height="7" rx="1.5" />
      </>
    ),
  },
  {
    name: "Trusted Advisors",
    text: "A page for your vetted advisors, each with a profile they can keep up to date themselves.",
    icon: (
      <>
        <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />
        <path d="M9 12l2 2 4-4" />
      </>
    ),
  },
  {
    name: "AI landing pages",
    text: "A page for one industry in your area, drafted for you and tied to your next meeting.",
    icon: (
      <>
        <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
        <path d="M19 15v4M17 17h4" />
      </>
    ),
  },
  {
    name: "Team & access",
    text: "Co-chairs share everything. Give an assistant just the screens they need.",
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
      </>
    ),
  },
];

function Features() {
  return (
    <section id="features" className="dl-features" aria-labelledby="dl-features-h">
      <div className="dl-wrap">
        <p className="dl-kicker">What you get</p>
        <h2 id="dl-features-h">Authority, outreach and marketing, in one place</h2>
        <p className="dl-lead">
          You bring the voice and the relationships. AI does the drafting and the legwork. Switch on the parts you want now and leave the rest off until you need them.
        </p>
        <div className="dl-cards">
          {FEATURES.map((feature) => (
            <div className="dl-card" key={feature.name}>
              <span className="dl-icon">
                <Icon>{feature.icon}</Icon>
              </span>
              <h3>{feature.name}</h3>
              <p>{feature.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ How it works */

function HowItWorks() {
  return (
    <section id="how" className="dl-how" aria-labelledby="dl-how-h">
      <div className="dl-wrap">
        <p className="dl-kicker">How it works</p>
        <h2 id="dl-how-h">From invitation to a live site in three steps</h2>
        <div className="dl-three">
          <div>
            <span className="dl-how-number">1</span>
            <h3>Accept your invitation</h3>
            <p>Open the link in your email, set a password and you are in. A guided first set-up asks for the few things your site needs.</p>
          </div>
          <div>
            <span className="dl-how-number">2</span>
            <h3>Connect your domain</h3>
            <p>
              Point <strong>app.your-domain.com</strong> at the platform and send email in your own name. Or start on a ready-made address and switch later.
            </p>
          </div>
          <div>
            <span className="dl-how-number">3</span>
            <h3>Build and publish</h3>
            <p>Add your photo, your groups and your next meeting. Nothing visitors see changes until you press Publish.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Your domain */

const PROMISES = [
  "Your logo and your photo on every page",
  "Invitations and confirmations sent from your own email address",
  "Your guests and leads stay yours. No other site can see them",
];

function YourDomain({ picture }: { picture: string | null }) {
  return (
    <section id="domain" className="dl-domain" {...behind(picture)} aria-labelledby="dl-domain-h">
      <div className="dl-wrap dl-domain-cols">
        <div className="dl-min">
          <p className="dl-kicker">Your domain</p>
          <h2 id="dl-domain-h">Your name on the door, not ours</h2>
          <p className="dl-lead">Your dashboard and your pages live on a subdomain of the domain you already own. Visitors see your brand from the address bar down.</p>
          <ul className="dl-promises">
            {PROMISES.map((promise) => (
              <li key={promise}>
                <Icon width={2.4}>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </Icon>
                {promise}
              </li>
            ))}
          </ul>
        </div>
        <div className="dl-addresses">
          <div className="dl-address">
            <span className="dl-address-dot" />
            <span>app.ceo-advisory-group.com</span>
            <span className="dl-live">Live</span>
          </div>
          <div className="dl-address dl-address-next">
            <span className="dl-address-dot" />
            <span>app.your-domain.com</span>
            <span className="dl-next">Yours next</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ The suite */

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

function Suite({ view }: { view: LandingView }) {
  const { steps, name } = view;
  const here = steps.findIndex((step) => step.here) + 1;
  return (
    <section id="suite" className="dl-suite" aria-labelledby="dl-suite-h">
      <div className="dl-wrap">
        <p className="dl-kicker">The suite</p>
        <h2 id="dl-suite-h">{capital(numberWord(steps.length))} steps, one connected flow</h2>
        <p className="dl-lead">
          {name} is step {numberWord(here)}. Each step hands off to the next, and each one is a separate service you can add when it suits you.
        </p>
        <ol className="dl-flow" style={{ "--dl-steps": steps.length } as CSSProperties}>
          {steps.map((step, index) => (
            <Step key={step.id} step={step} number={index + 1} last={index === steps.length - 1} />
          ))}
        </ol>
      </div>
    </section>
  );
}

function Step({ step, number, last }: { step: LandingStep; number: number; last: boolean }) {
  return (
    <li className={step.here ? "dl-card dl-here" : "dl-card"}>
      <span className="dl-number">{number}</span>
      <span className="dl-step-label">
        {step.here ? <span className="dl-dot" /> : null}
        {step.label}
      </span>
      <h3>{step.name}</h3>
      <p>{step.text}</p>
      {step.link ? (
        <a href={step.link}>
          Learn more<span className="sr-only"> about {step.name}</span>
        </a>
      ) : (
        <a href="#invite">Request an invitation</a>
      )}
      {last ? null : (
        <span className="dl-arrow" aria-hidden="true">
          <Icon size={16} width={3}>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </Icon>
        </span>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ Ask for your invitation */

const NEXT = ["We read your request and get in touch", "Your invitation arrives by email", "You set up your site and publish"];

function Invitation({ view }: { view: LandingView }) {
  return (
    <section id="invite" className="dl-invite" aria-labelledby="dl-invite-h">
      <div className="dl-wrap">
        <div className="dl-panel" {...behind(view.backgrounds.invite)}>
          <div className="dl-panel-cols">
            <div className="dl-min">
              <div className="dl-panel-brand">
                <Logo size={56} />
                <span>{view.name}</span>
              </div>
              <h2 id="dl-invite-h">Ask for your invitation</h2>
              <p className="dl-lead">{view.name} opens by invitation. Tell us a little about you and where your site should live, and we will be in touch.</p>
            </div>
            <ol className="dl-next-steps">
              {NEXT.map((text, index) => (
                <li key={text}>
                  <span>{index + 1}</span>
                  {text}
                </li>
              ))}
            </ol>
          </div>
          {/* The drawn form comes with step 26. Until then nobody is shown boxes that go nowhere. */}
          <div className="dl-form">
            <p className="dl-form-soon">
              <strong>The request form opens soon.</strong> Please come back to ask for your invitation.
            </p>
            <div className="dl-form-foot">
              <p>
                Already invited? <a href={view.links.signIn}>Sign in</a>
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ footer */

function Footer({ view }: { view: LandingView }) {
  return (
    <footer className="dl-foot">
      <div className="dl-wrap">
        <div className="dl-foot-brand">
          <Logo size={36} />
          {view.name}
        </div>
        <nav aria-label="Footer">
          <a href={view.links.terms}>Terms</a>
          <a href={view.links.privacy}>Privacy</a>
          <a href={view.links.signIn}>Sign in</a>
        </nav>
        <p>© {view.year} CEO Advisory Group | an Agility Engineers, LLC Platform</p>
      </div>
    </footer>
  );
}
