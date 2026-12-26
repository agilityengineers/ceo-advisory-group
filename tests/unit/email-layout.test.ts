import { describe, expect, it } from "vitest";
import { bodyHtml, emailHtml, escapeHtml } from "@/server/services/email-layout";

describe("the shared email layout", () => {
  it("prints the message's own words, a paragraph for each blank line", () => {
    const html = bodyHtml("Hello Ann,\n\nName: Ann Lee\nCompany: Lee & Sons\n\nThank you.");
    expect(html).toBe(
      [
        '<p style="margin:0 0 16px;">Hello Ann,</p>',
        '<p style="margin:0 0 16px;">Name: Ann Lee<br>Company: Lee &amp; Sons</p>',
        '<p style="margin:0 0 16px;">Thank you.</p>',
      ].join(""),
    );
  });

  it("never reads what somebody typed as HTML", () => {
    expect(escapeHtml(`<img src=x onerror="alert('1')">`)).toBe("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;");
    const html = bodyHtml(`Their message:\n<script>alert(1)</script> see https://evil.test/"><b>`);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    // An address inside a sentence stays text: only a line of its own becomes a link.
    expect(html).not.toContain("<a ");
  });

  it("draws the first address on a line of its own as the button, and any other as a link", () => {
    const html = bodyHtml("Set your password here:\nhttps://app.test/invite/one\n\nYour site:\nhttps://jane.test", "Set your password");
    expect(html.match(/display:inline-block/g)).toHaveLength(1);
    expect(html).toContain('<a href="https://app.test/invite/one" style="display:inline-block');
    expect(html).toContain(">Set your password</a>");
    // The address is still there to read and copy.
    expect(html).toContain("Or copy this address into your browser:");
    expect(html).toContain(">https://app.test/invite/one</a>");
    expect(html).toContain('<a href="https://jane.test" style="color:');
  });

  it("has no button unless the message names one", () => {
    expect(bodyHtml("Review it here:\nhttps://app.test/x")).not.toContain("display:inline-block");
  });

  it("puts the sender's name above the message and the footer under it", () => {
    const html = emailHtml({ brand: { name: "Lee & Co", logoUrl: "https://app.test/mark.png", footer: ["Lee & Co", "", "lee.test"] }, subject: "Hi <there>", text: "Hello" });
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Hi &lt;there&gt;</title>");
    expect(html).toContain('<img src="https://app.test/mark.png" width="32" height="32" alt=""');
    expect(html).toContain("Lee &amp; Co<br>lee.test");
    expect(emailHtml({ brand: { name: "Lee", footer: [] }, subject: "Hi", text: "Hello" })).not.toContain("<img");
  });
});
