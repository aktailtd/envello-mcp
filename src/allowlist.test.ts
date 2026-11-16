import { describe, expect, it } from "vitest";
import { checkSendAllowed, extractAddress, isAddressAllowed } from "./allowlist.js";

describe("extractAddress", () => {
  it.each([
    ["a@example.com", "a@example.com"],
    ["  A@Example.COM ", "a@example.com"],
    ["Alice <alice@example.com>", "alice@example.com"],
    ['"Doe, Jane" <Jane@Example.com>', "jane@example.com"],
  ])("%s -> %s", (value, expected) => {
    expect(extractAddress(value)).toBe(expected);
  });

  it.each([
    "allowed@ok.com <evil@bad.com>",
    "a@ok.com, evil@bad.com",
    "evil@bad.com, Name <a@ok.com>",
    "<a@ok.com> <evil@bad.com>",
    "a@b@ok.com",
    "a b@ok.com",
    "not-an-address",
    "Name <>",
  ])("fails closed on %s", (value) => {
    expect(extractAddress(value)).toBeUndefined();
  });
});

describe("isAddressAllowed", () => {
  const list = ["ops@example.com", "@team.example.org"];

  it("matches an exact address, case-insensitively", () => {
    expect(isAddressAllowed("OPS@example.com", list)).toBe(true);
    expect(isAddressAllowed("Ops Team <ops@EXAMPLE.com>", list)).toBe(true);
  });

  it("matches any address on an @domain entry", () => {
    expect(isAddressAllowed("anyone@team.example.org", list)).toBe(true);
  });

  it.each([
    "other@example.com",
    "x@sub.team.example.org",
    "x@team.example.org.evil.com",
    "x@evil-team.example.org",
    "allowed@ok.com <evil@bad.com>",
  ])("rejects %s", (value) => {
    expect(isAddressAllowed(value, list)).toBe(false);
  });
});

describe("checkSendAllowed", () => {
  const email = { from: "app@example.com", to: "user@customer.test", subject: "Hi", text: "Hello" };

  it("allows everything when no list is set", () => {
    expect(checkSendAllowed({ ...email, to: "anyone@anywhere.test" }, {})).toBeUndefined();
  });

  it("checks from against the sender list only", () => {
    const allowlist = { from: ["app@example.com"] };
    expect(checkSendAllowed(email, allowlist)).toBeUndefined();
    expect(checkSendAllowed({ ...email, from: "ceo@example.com" }, allowlist)).toMatch(/from.*ceo@example\.com/);
  });

  it("checks to, cc and bcc against the recipient list", () => {
    const allowlist = { recipients: ["@customer.test"] };
    expect(checkSendAllowed({ ...email, to: ["a@customer.test", "b@customer.test"] }, allowlist)).toBeUndefined();
    expect(checkSendAllowed({ ...email, to: ["a@customer.test", "x@evil.test"] }, allowlist)).toMatch(/to/);
    expect(checkSendAllowed({ ...email, cc: "x@evil.test" }, allowlist)).toMatch(/cc/);
    expect(checkSendAllowed({ ...email, bcc: ["x@evil.test"] }, allowlist)).toMatch(/bcc/);
  });

  it("requires reply_to to be on either list once any list is set", () => {
    const recipientsOnly = { recipients: ["@customer.test"] };
    expect(checkSendAllowed({ ...email, reply_to: "x@evil.test" }, recipientsOnly)).toMatch(/reply_to/);
    expect(checkSendAllowed({ ...email, reply_to: "help@customer.test" }, recipientsOnly)).toBeUndefined();

    const both = { from: ["@example.com"], recipients: ["@customer.test"] };
    expect(checkSendAllowed({ ...email, reply_to: "support@example.com" }, both)).toBeUndefined();
    expect(checkSendAllowed({ ...email, reply_to: "x@evil.test" }, both)).toMatch(/reply_to/);
  });
});
