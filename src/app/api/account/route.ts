// ============================================================
// /api/account
//
//   GET   — current caller's account + role. Any member.
//   PATCH — update account name and/or logo_url. Admin+.
//
// Why both verbs share a route file
//   They speak about the same singular resource (the caller's
//   account) and reuse the same `requireRole` plumbing. Splitting
//   them across files would duplicate the `account_id` lookup
//   without buying anything.
// ============================================================

import { NextResponse } from "next/server";

import {
  requireRole,
  getCurrentAccount,
  toErrorResponse,
} from "@/lib/auth/account";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { isSkinId, type SkinId } from "@/lib/skins";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    return NextResponse.json({
      account: ctx.account,
      role: ctx.role,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

const MAX_NAME_LEN = 80;
const MAX_LOGO_URL_LEN = 2048;

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");

    // Per-user limit on admin-class mutations. Bounds accidental
    // abuse (script run in a loop) and a compromised admin session
    // spamming renames. Each admin endpoint keys its own bucket so
    // one route doesn't starve another.
    const limit = checkRateLimit(
      `admin:rename:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400 },
      );
    }
    const body = rawBody as {
      name?: unknown;
      logo_url?: unknown;
      skin?: unknown;
    };
    const hasName = Object.prototype.hasOwnProperty.call(body, "name");
    const hasLogo = Object.prototype.hasOwnProperty.call(body, "logo_url");
    const hasSkin = Object.prototype.hasOwnProperty.call(body, "skin");
    if (!hasName && !hasLogo && !hasSkin) {
      return NextResponse.json(
        { error: "Provide 'name', 'logo_url' and/or 'skin'" },
        { status: 400 },
      );
    }

    const update: {
      name?: string;
      logo_url?: string | null;
      skin?: SkinId;
    } = {};

    if (hasName) {
      if (typeof body.name !== "string") {
        return NextResponse.json(
          { error: "'name' must be a string" },
          { status: 400 },
        );
      }
      const name = body.name.trim();
      if (name.length === 0) {
        return NextResponse.json(
          { error: "Account name cannot be empty" },
          { status: 400 },
        );
      }
      if (name.length > MAX_NAME_LEN) {
        return NextResponse.json(
          { error: `Account name must be ${MAX_NAME_LEN} characters or fewer` },
          { status: 400 },
        );
      }
      update.name = name;
    }

    if (hasLogo) {
      if (body.logo_url === null) {
        update.logo_url = null;
      } else if (typeof body.logo_url === "string") {
        const logoUrl = body.logo_url.trim();
        if (logoUrl.length === 0) {
          update.logo_url = null;
        } else {
          if (logoUrl.length > MAX_LOGO_URL_LEN) {
            return NextResponse.json(
              { error: `'logo_url' must be ${MAX_LOGO_URL_LEN} characters or fewer` },
              { status: 400 },
            );
          }
          let parsed: URL;
          try {
            parsed = new URL(logoUrl);
          } catch {
            return NextResponse.json(
              { error: "'logo_url' must be a valid URL" },
              { status: 400 },
            );
          }
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return NextResponse.json(
              { error: "'logo_url' must use http or https" },
              { status: 400 },
            );
          }
          update.logo_url = logoUrl;
        }
      } else {
        return NextResponse.json(
          { error: "'logo_url' must be a string or null" },
          { status: 400 },
        );
      }
    }

    if (hasSkin) {
      if (!isSkinId(body.skin)) {
        return NextResponse.json(
          { error: "'skin' must be 'default' or 'dr_spider'" },
          { status: 400 },
        );
      }
      update.skin = body.skin;
    }

    // RLS allows this UPDATE because accounts_update requires
    // `is_account_member(id, 'admin')`, and requireRole already
    // guaranteed the caller is admin+.
    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(update)
      .eq("id", ctx.accountId)
      .select("id, name, logo_url, skin")
      .single();

    if (error) {
      console.error("[PATCH /api/account] update error:", error);
      return NextResponse.json(
        { error: "Failed to update account" },
        { status: 500 },
      );
    }

    return NextResponse.json({ account: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
