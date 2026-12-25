import { PLATFORM } from "@/features/platform/identity";

/**
 * Standardized Privacy Policy and Terms of Service for CEO Advisory Group
 * sites and for Chair Dashboard, the application chairs sign in to.
 *
 * Two names on purpose. CEO Advisory Group is what a visitor sees: the
 * general site and the chairs' sites. Chair Dashboard is the product a
 * chair signs in to and pays for. Agility Engineers, LLC keeps both.
 *
 * Written as plain text with `## Heading` sections and `- Bullet` items so
 * chairs can read and edit it cleanly in the dashboard while the public pages
 * render structured headings, lists, and paragraphs safely without raw HTML.
 */

export const LEGAL_EFFECTIVE_DATE = "December 24, 2026";

/** The names the text uses, said once. */
const APP = PLATFORM.name;
const COMPANY = PLATFORM.company;

/**
 * The original short starter copy shipped with early sites. Any site whose
 * stored legal text is empty or still matches these exact strings upgrades
 * automatically to the standardized policy without overwriting custom edits.
 */
export const LEGACY_STARTER_LEGAL = {
  terms:
    "The information on this site is general and is offered as it is, with no promise that it fits your situation. " +
    "Nothing here is legal, financial or professional advice.\n\n" +
    "The names and logos shown belong to their owners. You may link to this site, but please do not copy its content without asking first.\n\n" +
    "We may change this site and these terms at any time.",
  privacy:
    "When you fill in a form on this site, we keep the details you give us, such as your name, email address and phone number. " +
    "We use them to reply to you and to arrange what you asked for.\n\n" +
    "We do not sell your details. We share them only with the services that help us run this site and send email.\n\n" +
    "Videos on this site come from YouTube or Vimeo. They load only when you press play, and those services then apply their own privacy policies.\n\n" +
    "To see what we hold about you, or to have it removed, contact us.",
} as const;

export const STANDARD_PRIVACY_POLICY = `Effective date: ${LEGAL_EFFECTIVE_DATE}

This Privacy Policy explains how CEO Advisory Group, ${APP}, and the independent Vistage Chairs using this platform collect, use, store, and protect information when you visit a Chair website, submit a form, or sign in to ${APP}, the application Chairs and their teams use to manage their sites. CEO Advisory Group and ${APP} are operated by ${COMPANY} ("we", "us").

## 1. Information We Collect

We collect only the information needed to operate our websites, respond to inquiries, and provide invited users with access to their dashboards.

- Form and inquiry details: When you request a CEO interview, contact a Chair, request a seat at a group meeting, register for an event, request a Trusted Advisor introduction, or submit speaker materials, we collect the details you enter—such as your name, business email address, phone number, company name, job title, and message notes.
- Account and sign-in information (Clerk and Google Sign-In): Access to Chair, Co-Chair, Assistant, Event Co-Host, and Trusted Advisor dashboards is by invitation only. Authentication is provided by Clerk. When you sign in with email and password or with Google Sign-In (Google OAuth), we receive your basic identity profile (such as your name, email address, and profile image) and session identifiers needed to verify your identity and role.
- Billing information (Stripe): A Chair who enrolls in a paid plan or add-on pays on a page hosted by Stripe. We never receive or store card numbers. We keep the Stripe customer and subscription identifiers, which plan or add-on was chosen, its status, and when the period paid for ends.
- Uploaded content and media: Chairs, team members, Trusted Advisors, and invited Speakers may upload profile photos, logos, biographies, presentation decks, and PDF resources to appear on public or member-authorized pages.
- Technical and security logs: When you visit our websites or submit a form, our infrastructure records basic request metadata—such as IP address, browser headers, and timestamps—to route custom domains, prevent spam, enforce rate limits, and maintain platform security.

## 2. How We Use Your Information

We use the information we collect to:

- Respond to CEO interview inquiries, contact messages, meeting seat requests, event sign-ups, and Trusted Advisor introductions.
- Authenticate invited users, verify role-based permissions, and keep each Chair's workspace isolated from other sites.
- Deliver transactional emails such as account invitations, meeting or event confirmations, new-inquiry notifications, and Chair outreach messages (each outreach message includes a one-click unsubscribe link).
- Host and serve public Chair sites, custom domains, and uploaded files.
- Provide the plans and add-ons a Chair has enrolled in, and keep each account in step with its subscription.
- Monitor reliability, prevent abuse, and comply with applicable legal obligations.

## 3. Google Sign-In and Google User Data (Limited Use)

When you choose to sign in using Google through our authentication provider (Clerk), we request only basic Google account profile scopes (openid, email, and profile)—specifically your name, email address, and profile photo.

- Purpose limitation: Google user data is used strictly to authenticate your identity, match you to an existing invitation or account on ${APP}, and display your name or profile photo inside your account.
- No advertising or sale of data: We do not sell Google user data, do not use it for targeted advertising or marketing profiles, and do not share it with third parties except with our authentication provider (Clerk) as necessary to provide sign-in or as required by law.
- Google API Services User Data Policy: Our use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.
- Revoking access: You may revoke ${APP}'s access to your Google account at any time from your Google Account permissions page (myaccount.google.com/permissions).

## 4. Third-Party Service Providers

We do not sell your personal information. We share information only with trusted infrastructure and service providers that help us operate the platform:

- Clerk: Manages user authentication, multi-factor verification, session security, and Google OAuth sign-in.
- Cloudflare (Workers, DNS, and R2 Storage): Routes custom domains, protects against malicious traffic, and stores uploaded media and documents.
- SendGrid: Delivers transactional emails, invitations, confirmations, and notifications.
- Stripe: Takes payment for the plans and add-ons a Chair enrolls in, on Stripe's own pages. Visitors to a Chair's website are never asked to pay.
- YouTube and Vimeo: Embedded videos on Chair websites load only when you press play, at which point YouTube's or Vimeo's own privacy policies apply.
- Optional AI writing providers: If a Chair connects their own AI API key to draft landing page text, only the page-copy prompts entered by that Chair are sent to their chosen provider. Visitor personal information is never sent to AI providers or used to train AI models.

## 5. Cookies and Essential Storage

We use strictly necessary cookies and session tokens—primarily issued by Clerk—to keep signed-in users authenticated, maintain session security, and protect forms from automated abuse. We do not deploy third-party advertising trackers or cross-site behavioral tracking cookies.

## 6. Data Isolation, Security, and Retention

Each Chair's site data is logically isolated in our database using row-level access controls so one site cannot view another site's leads, contacts, or settings. Data is encrypted in transit over HTTPS/TLS, and stored integration credentials are encrypted at rest.

We retain inquiry records, account data, and uploaded files only for as long as needed to provide the service, support the Chair's business relationship with you, or satisfy legal obligations. You may request deletion of your personal information at any time.

## 7. Your Privacy Rights and Choices

Depending on where you live, you may have the right to request access to the personal information we hold about you, ask us to correct inaccurate information, or ask us to delete your information.

- To opt out of outreach emails, use the unsubscribe link at the bottom of any outreach message.
- To request access, correction, or deletion of your personal data—or to ask questions about how your data is handled—please reach out using the Contact Us page on this site or email the platform administrator.

## 8. Children's Privacy

This platform is designed for business executives, Chairs, and professional advisors. It is not directed to individuals under 16 years of age, and we do not knowingly collect personal information from children.

## 9. Changes to This Privacy Policy

We may update this Privacy Policy from time to time to reflect changes in our practices, technology, or legal requirements. When we make updates, we will revise the effective date at the top of this page.`;

export const STANDARD_TERMS_OF_SERVICE = `Effective date: ${LEGAL_EFFECTIVE_DATE}

These Terms of Service govern your access to and use of CEO Advisory Group websites, Chair sites, and ${APP}, the web application Chairs and their teams sign in to. All of them are operated by ${COMPANY} ("we", "us"). By visiting this site or signing in to an account, you agree to these Terms.

## 1. Purpose of the Platform

CEO Advisory Group provides informational websites for independent Vistage Chairs and peer advisory groups, with public forms for requesting CEO interviews, group meeting seats, event registrations, and Trusted Advisor introductions. ${APP} is the invitation-only application through which Chairs, Co-Chairs, Assistants, Event Co-Hosts, Trusted Advisors, and Speakers manage those websites.

## 2. Accounts, Invitations, and Authentication

Dashboard access is by invitation only. Account authentication is powered by Clerk and supports email/password sign-in and Google Sign-In.

- You agree to provide accurate account information and to keep your sign-in credentials secure.
- You are responsible for all activity taken under your account and must notify us promptly if you suspect unauthorized access.
- Access permissions are role-based and controlled by the relevant Chair or platform administrator. We may adjust or revoke access when a role or invitation ends.

## 3. Acceptable Use

When using any public page, form, or dashboard on this platform, you agree not to:

- Submit false, misleading, spam, or automated bulk inquiries through any form.
- Attempt to access another Chair's workspace, private advisor contact details, or any account or data you are not authorized to view.
- Upload malicious code, infringing materials, or unlawful, defamatory, or harassing content.
- Probe, scrape, disrupt, or bypass rate limits, authentication controls, or security measures on the platform.

## 4. User Content, Chair Sites, and Speaker Materials

Chairs, team members, Trusted Advisors, and Speakers retain ownership of the text, photographs, logos, biographies, and documents they upload to the platform. By uploading content, you grant us a limited, non-exclusive license to host, store, display, and deliver that content as needed to operate the website and features you configure.

You represent that you have the necessary rights and permissions to upload and publish any materials you submit.

## 5. Informational Only — No Professional Advice

Content published on this site is provided for general informational purposes regarding CEO peer advisory groups, meetings, events, and executive coaching. Nothing on this site constitutes legal, financial, tax, accounting, investment, or other regulated professional advice, nor does visiting this site or submitting a form create a client, fiduciary, or advisory relationship.

## 6. Independent Chairs, Trademarks, and Third-Party Services

Vistage Chairs operate independent practices. All trademarks, service marks, and logos—including Vistage marks—belong to their respective owners and are used with permission where applicable.

Our websites may link to or integrate with third-party services such as Clerk, Google Sign-In, Stripe, YouTube, Vimeo, LinkedIn, SendGrid, Cloudflare, or external calendar booking tools. Your use of third-party services is governed by those providers' own terms and privacy policies.

## 7. Plans, Add-Ons, and Payments

Visitors pay nothing to use a Chair's website or any form on it. A Chair may use ${APP} with a free account, or enroll in a paid plan or add-on inside ${APP}.

- Payment is taken by Stripe, on Stripe's own pages. We never receive or store card numbers.
- A plan or add-on is a subscription. It renews at the price and interval shown before you pay, until it is cancelled.
- A Chair can change their card, see their invoices, or cancel at any time from Manage billing inside ${APP}.
- A cancelled plan stays active until the end of the period already paid for. The account then becomes a free account, and what the Chair made is kept.
- For a question about a charge, please use the contact details on this page.

## 8. Disclaimer of Warranties

The platform and all content are provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied, including implied warranties of merchantability, fitness for a particular purpose, accuracy, or non-infringement. We do not guarantee uninterrupted or error-free operation.

## 9. Limitation of Liability

To the fullest extent permitted by applicable law, ${COMPANY}, CEO Advisory Group, ${APP}, and participating Chairs shall not be liable for any indirect, incidental, special, consequential, or punitive damages, or any loss of profits, data, or business opportunities arising from or related to your use of the site or application.

## 10. Suspension, Termination, and Changes to These Terms

We may suspend or terminate access to the platform if we believe these Terms have been violated or if necessary to protect the security and integrity of the service. We may update these Terms from time to time by posting a revised version with an updated effective date. Continued use of the site after changes are posted constitutes acceptance of the updated Terms.

## 11. Contact Us

If you have questions about these Terms of Service or need to reach us regarding your account or content on this site, please use the Contact Us page of this site, or the contact details shown on this page.`;

/**
 * A short mark of a text: its length and a hash of it. Enough to know a
 * site still holds an earlier standard text word for word, without
 * keeping every earlier text in the code.
 */
export function legalFingerprint(text: string): string {
  const clean = text.replace(/\r\n/g, "\n").trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${clean.length}:${hash.toString(16).padStart(8, "0")}`;
}

/**
 * The standard texts of earlier dates, by their marks. A new site is given
 * the standard text as its own, so most sites hold one of these word for
 * word. When the standard changes, add the mark of the text it replaces
 * here (legalFingerprint of the old text), or sites keep showing the old one.
 */
export const EARLIER_STANDARD_LEGAL: Record<"terms" | "privacy", readonly string[]> = {
  // December 13, 2026: before plans and payments, and before the application was named Chair Dashboard.
  terms: ["4782:3180f132"],
  privacy: ["6478:e14081ad"],
};

/**
 * Returns the legal text to display for a site. If the chair has not
 * written text of their own (it is empty, the first short placeholder, or
 * an earlier standard text word for word), returns the standard text of
 * today, so every site keeps up without a chair's own words being touched.
 */
export function resolveLegalText(page: "contact" | "terms" | "privacy", stored: string): string {
  const trimmed = stored.replace(/\r\n/g, "\n").trim();
  if (page === "terms") {
    if (!trimmed || trimmed === LEGACY_STARTER_LEGAL.terms || EARLIER_STANDARD_LEGAL.terms.includes(legalFingerprint(trimmed))) return STANDARD_TERMS_OF_SERVICE;
    return trimmed;
  }
  if (page === "privacy") {
    if (!trimmed || trimmed === LEGACY_STARTER_LEGAL.privacy || EARLIER_STANDARD_LEGAL.privacy.includes(legalFingerprint(trimmed))) return STANDARD_PRIVACY_POLICY;
    return trimmed;
  }
  return trimmed;
}
