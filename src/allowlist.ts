import type { SendEmailInput } from "./client.js";

/**
 * Optional sender/recipient allowlists for send_email. A prompt-injected agent
 * holding a live key could otherwise mail anyone from any verified domain.
 * Entries are lowercased exact addresses or `@domain` (that domain only, no
 * subdomains). An unset list means no restriction for that field.
 */
export interface SendAllowlist {
  readonly from?: readonly string[];
  readonly recipients?: readonly string[];
}

export const ALLOWED_FROM_ENV = "ENVELLO_ALLOWED_FROM";
export const ALLOWED_RECIPIENTS_ENV = "ENVELLO_ALLOWED_RECIPIENTS";

const DISPLAY_NAME_FORM = /^([^<>]*)<([^<>]*)>$/;
const BARE_ADDRESS = /^[^@\s,;<>"]+@[^@\s,;<>"]+$/;

/**
 * Reduces `addr` or `Name <addr>` to one lowercased address, or undefined.
 * Fails closed on anything that might hide a second address (commas, extra
 * angle brackets, an `@` in the display name), since the API's parser may be
 * more lenient than ours and we must never approve an address it would see
 * differently.
 */
export function extractAddress(value: string): string | undefined {
  const trimmed = value.trim();
  const match = DISPLAY_NAME_FORM.exec(trimmed);
  if (match && match[1]?.includes("@")) return undefined;
  const candidate = (match ? (match[2] ?? "") : trimmed).trim().toLowerCase();
  return BARE_ADDRESS.test(candidate) ? candidate : undefined;
}

function matchesEntry(address: string, entry: string): boolean {
  if (entry.startsWith("@")) return address.slice(address.lastIndexOf("@")) === entry;
  return address === entry;
}

export function isAddressAllowed(value: string, list: readonly string[]): boolean {
  const address = extractAddress(value);
  return address !== undefined && list.some((entry) => matchesEntry(address, entry));
}

function asList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function firstDisallowed(values: string[], list: readonly string[]): string | undefined {
  return values.find((value) => !isAddressAllowed(value, list));
}

/** Returns a reason the send is refused, or undefined if every address is allowed. */
export function checkSendAllowed(email: SendEmailInput, allowlist: SendAllowlist): string | undefined {
  const { from, recipients } = allowlist;

  if (from && !isAddressAllowed(email.from, from)) {
    return `from address "${email.from}" is not in ${ALLOWED_FROM_ENV}.`;
  }

  if (recipients) {
    for (const field of ["to", "cc", "bcc"] as const) {
      const blocked = firstDisallowed(asList(email[field]), recipients);
      if (blocked !== undefined) return `${field} address "${blocked}" is not in ${ALLOWED_RECIPIENTS_ENV}.`;
    }
  }

  // reply_to decides where replies go, so an attacker-controlled one is a
  // phishing vector even with a locked-down sender. Accept it if it is on
  // either configured list.
  if (email.reply_to !== undefined && (from || recipients)) {
    const either = [...(from ?? []), ...(recipients ?? [])];
    if (!isAddressAllowed(email.reply_to, either)) {
      return `reply_to address "${email.reply_to}" is not in ${ALLOWED_FROM_ENV} or ${ALLOWED_RECIPIENTS_ENV}.`;
    }
  }

  return undefined;
}
