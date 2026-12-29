// ============================================================
// Browser title / favicon per account.
//
// Mirrors the sidebar's brand rules:
//   1. Account logo -> logo.
//   2. No logo but account name differs from the user's name ->
//      account name + monogram.
//   3. Personal account (same names) -> 737 Agency fallback.
// ============================================================

export const PLATFORM_BRAND = "737 Agency";
export const PLATFORM_TITLE = `${PLATFORM_BRAND} · CRM`;
export const PLATFORM_FAVICON = "/icon";

export interface AccountDocumentBrandingInput {
  accountName: string | null | undefined;
  profileName: string | null | undefined;
  logoUrl: string | null | undefined;
}

export interface AccountDocumentBranding {
  /** Visible account brand, falling back to 737 Agency. */
  brandName: string;
  /** Browser tab title. */
  title: string;
  /** Favicon URL or inline monogram. */
  faviconHref: string;
  /** Set for the inline SVG monogram; omitted for logos and the base icon. */
  faviconType?: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function monogramFavicon(accountName: string): { href: string; type: string } {
  const initial = Array.from(accountName.trim())[0]?.toLocaleUpperCase() || "?";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#7c3aed"/><text x="16" y="22" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="17" font-weight="700" fill="#ffffff">${escapeXml(initial)}</text></svg>`;
  return {
    href: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    type: "image/svg+xml",
  };
}

export function resolveAccountDocumentBranding(
  input: AccountDocumentBrandingInput,
): AccountDocumentBranding {
  const accountName = input.accountName?.trim() ?? "";
  const profileName = input.profileName?.trim() ?? "";
  const logoUrl = input.logoUrl?.trim() || null;
  const hasCustomAccount =
    accountName.length > 0 && accountName !== profileName;
  const brandName =
    logoUrl || hasCustomAccount
      ? accountName || PLATFORM_BRAND
      : PLATFORM_BRAND;

  if (logoUrl) {
    return {
      brandName,
      title: `${brandName} · CRM`,
      faviconHref: logoUrl,
    };
  }

  if (hasCustomAccount) {
    const favicon = monogramFavicon(accountName);
    return {
      brandName,
      title: `${brandName} · CRM`,
      faviconHref: favicon.href,
      faviconType: favicon.type,
    };
  }

  return {
    brandName,
    title: PLATFORM_TITLE,
    faviconHref: PLATFORM_FAVICON,
  };
}
