import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { plainText, validTwilioSignature, WhatsApp } from "../src/whatsapp.js";

describe("twilio", () => {
  it("turns buttons into numbered choices", () => {
    const r = plainText({ to: "1", type: "interactive", interactive: { type: "button", body: { text: "Send $5?" }, action: { buttons: [{ type: "reply", reply: { id: "yes", title: "Yes" } }, { type: "reply", reply: { id: "no", title: "No" } }] } } });
    expect(r.text).toContain("1. Yes");
    expect(r.text).toContain("2. No");
    expect(r.options.map((o) => o.id)).toEqual(["yes", "no"]);
  });
  it("puts a link button's address in the text", () => {
    const r = plainText({ type: "interactive", interactive: { type: "cta_url", body: { text: "Pay here" }, action: { parameters: { display_text: "Pay", url: "https://x.test/p" } } } });
    expect(r.text).toContain("Pay: https://x.test/p");
  });
  it("checks Twilio's signature", () => {
    const url = "https://bot.test/twilio";
    const params = { From: "whatsapp:+15550000000", Body: "hi" };
    const sig = createHmac("sha1", "tok").update(url + "Bodyhi" + "Fromwhatsapp:+15550000000").digest("base64");
    expect(validTwilioSignature(url, params, sig, "tok")).toBe(true);
    expect(validTwilioSignature(url, params, sig, "other")).toBe(false);
  });
  it("maps a typed number back to the button id", async () => {
    const wa = new WhatsApp({ TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_WHATSAPP_FROM: "whatsapp:+1" } as any);
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 201 })) as any;
    await wa.buttons("2340000000000", "Pick", [{ id: "a", title: "Alpha" }, { id: "b", title: "Beta" }]);
    globalThis.fetch = orig;
    expect(wa.resolveChoice("2340000000000", "2")).toBe("b");
    expect(wa.resolveChoice("2340000000000", "alpha")).toBe("a");
    expect(wa.resolveChoice("2340000000000", "hello")).toBe("hello");
  });
});
