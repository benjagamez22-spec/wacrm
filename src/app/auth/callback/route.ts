import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";

function getOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to the request host when the configured URL is invalid.
    }
  }

  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) {
    return `${forwardedProto || requestUrl.protocol.replace(":", "")}://${forwardedHost}`;
  }
  return requestUrl.origin;
}

function safeNext(raw: string | null): string {
  const fallback = "/reset-password";
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }
  return raw;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const supabase = await createClient();
  const origin = getOrigin(request);
  const next = safeNext(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");

  let authenticated = false;
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    authenticated = !error;
    if (error) {
      console.error("[auth/callback] code exchange failed:", error.message);
    }
  } else if (tokenHash && type === "recovery") {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });
    authenticated = !error;
    if (error) {
      console.error("[auth/callback] recovery token verification failed:", error.message);
    }
  }

  if (authenticated) {
    return NextResponse.redirect(new URL(next, origin));
  }

  // The reset page shows the localized "invalid or expired link" state when
  // there is no recovery session to work with.
  return NextResponse.redirect(new URL("/reset-password", origin));
}
