import type { Metadata } from "next";
import { getCurrentAccount } from "@/lib/auth/account";
import { resolveAccountDocumentBranding } from "@/lib/brand/account-document";
import { DashboardShell } from "./dashboard-shell";

// The account name/logo are read from the session on every request so
// the browser tab and favicon follow the active tenant. The authed app
// is always personalized, so static rendering would be wrong anyway.
export const dynamic = "force-dynamic";

const ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: {
    index: false,
    follow: false,
    noimageindex: true,
  },
};

export async function generateMetadata(): Promise<Metadata> {
  try {
    const ctx = await getCurrentAccount();
    const branding = resolveAccountDocumentBranding({
      accountName: ctx.account.name,
      profileName: ctx.profileName,
      logoUrl: ctx.account.logo_url,
    });
    return {
      title: { absolute: branding.title },
      icons: {
        icon: [
          {
            url: branding.faviconHref,
            ...(branding.faviconType ? { type: branding.faviconType } : {}),
          },
        ],
      },
      robots: ROBOTS,
    };
  } catch {
    // Unauthenticated or unavailable: keep the root platform branding.
    return { robots: ROBOTS };
  }
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardShell>{children}</DashboardShell>;
}
