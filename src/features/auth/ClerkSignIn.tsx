"use client";

import { SignIn } from "@clerk/nextjs";
import type { ComponentProps } from "react";

type SignInAppearance = NonNullable<ComponentProps<typeof SignIn>["appearance"]>;

const appearance: SignInAppearance = {
  variables: {
    colorPrimary: "#0a679e",
    colorForeground: "#12283a",
    colorMutedForeground: "#3b4d5c",
    colorBackground: "#ffffff",
    colorInput: "#ffffff",
    colorInputForeground: "#12283a",
    colorDanger: "#a3261b",
    colorNeutral: "#12283a",
    fontFamily: 'var(--font-open-sans), "Open Sans", sans-serif',
    borderRadius: "10px",
  },
  elements: {
    rootBox: {
      width: "100%",
      minWidth: "0",
    },
    cardBox: {
      width: "100%",
      maxWidth: "100%",
      minWidth: "0",
      boxSizing: "border-box",
      overflow: "visible",
      boxShadow: "none",
      border: "none",
      background: "transparent",
    },
    card: {
      padding: "2px",
      width: "100%",
      minWidth: "0",
      boxSizing: "border-box",
      overflow: "visible",
      boxShadow: "none",
      border: "none",
      background: "transparent",
    },
    headerTitle: {
      fontSize: "28px",
      lineHeight: "1.2",
      fontWeight: "800",
      color: "#12283a",
      textAlign: "left",
    },
    headerSubtitle: {
      fontSize: "15px",
      lineHeight: "1.5",
      color: "#3b4d5c",
      textAlign: "left",
    },
    socialButtonsBlockButton: {
      boxSizing: "border-box",
      minHeight: "46px",
      borderRadius: "10px",
      border: "1px solid #c5d2db",
      boxShadow: "none",
      backgroundColor: "#ffffff",
      color: "#12283a",
      fontWeight: "600",
    },
    formFieldLabel: {
      fontSize: "13px",
      fontWeight: "700",
      color: "#12283a",
    },
    formFieldInput: {
      boxSizing: "border-box",
      width: "100%",
      minWidth: "0",
      minHeight: "46px",
      borderRadius: "10px",
      border: "1px solid #c5d2db",
      boxShadow: "none",
      backgroundColor: "#ffffff",
      fontSize: "15px",
      color: "#12283a",
    },
    formButtonPrimary: {
      minHeight: "48px",
      borderRadius: "12px",
      backgroundColor: "#ffb400",
      color: "#10202d",
      fontSize: "16px",
      fontWeight: "700",
      boxShadow: "none",
    },
    footer: {
      background: "transparent",
      border: "none",
      boxShadow: "none",
    },
    footerAction: {
      display: "none",
    },
  },
};

/**
 * Clerk's built-in SignIn component, styled to blend into AuthFrame.
 * Automatically displays every authentication method enabled in Clerk
 * (such as Google OAuth and email/password) and handles OAuth callbacks
 * on the catch-all /sign-in/[[...rest]] and /advisor/sign-in/[[...rest]] routes.
 */
export function ClerkSignIn({ advisor }: { advisor?: boolean } = {}) {
  const path = advisor ? "/advisor/sign-in" : "/sign-in";
  // A Trusted Advisor lands on their own screen, never the chair's dashboard.
  const destination = advisor ? "/advisor" : "/dashboard";

  return (
    <div className="auth-clerk">
      <SignIn
        routing="path"
        path={path}
        fallbackRedirectUrl={destination}
        forceRedirectUrl={advisor ? destination : undefined}
        appearance={appearance}
      />
      <div className="auth-foot">
        <strong>First time here?</strong>{" "}
        {advisor
          ? "Open the invitation email from your chair to activate your account, or sign in with your invited email."
          : "Open your invitation email to activate your account, or sign in with your invited email."}
      </div>
      <p className="auth-note">
        {advisor ? "Only Trusted Advisors invited by the chair can sign in." : "Only people who have been invited can sign in."}
      </p>
    </div>
  );
}
