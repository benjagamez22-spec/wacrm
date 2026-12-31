"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { DEFAULT_SKIN, type SkinId } from "@/lib/skins";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsPanelHead } from "./settings-panel-head";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
];

/**
 * Per-account branding for the sidebar's workspace mark.
 *
 * `accounts.name` doubles as the visible brand name once it differs from
 * the user's own name; `accounts.logo_url` holds the uploaded logo. Both
 * are admin+ fields guarded by the accounts_update RLS policy and
 * PATCH /api/account.
 */
export function BrandPanel() {
  const t = useTranslations("Settings.brand");
  const tSidebar = useTranslations("Sidebar");
  const supabase = createClient();
  const {
    account,
    accountId,
    profile,
    canEditSettings,
    profileLoading,
    refreshProfile,
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(account?.name ?? "");
  const [pendingLogo, setPendingLogo] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [skin, setSkin] = useState<SkinId>(account?.skin ?? DEFAULT_SKIN);
  const [saving, setSaving] = useState(false);

  // Pull the saved values back when the account context refreshes.
  useEffect(() => {
    setName(account?.name ?? "");
    setSkin(account?.skin ?? DEFAULT_SKIN);
    setPendingLogo(null);
    setRemoveLogo(false);
    setPreviewUrl(null);
  }, [account?.id, account?.name, account?.logo_url, account?.skin]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const effectiveName = name.trim() || account?.name || "";
  const hasCustomAccount =
    effectiveName.length > 0 && effectiveName !== (profile?.full_name ?? "");
  const displayedLogo = previewUrl ?? (removeLogo ? null : account?.logo_url ?? null);
  const disabled = saving || profileLoading || !canEditSettings;
  const dirty =
    !!account &&
    (name.trim() !== (account.name ?? "") ||
      pendingLogo !== null ||
      removeLogo ||
      skin !== (account.skin ?? DEFAULT_SKIN));

  function pickFile(file: File | undefined) {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type) || file.size > MAX_LOGO_BYTES) {
      toast.error(t("invalidFile"));
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingLogo(file);
    setPreviewUrl(URL.createObjectURL(file));
    setRemoveLogo(false);
  }

  function removeCurrentLogo() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPendingLogo(null);
    setRemoveLogo(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!account || !accountId || !canEditSettings) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error(t("nameRequired"));
      return;
    }

    setSaving(true);
    try {
      let nextLogoUrl = removeLogo ? null : (account.logo_url ?? null);

      if (pendingLogo) {
        const ext =
          pendingLogo.name.split(".").pop()?.toLowerCase() ||
          (pendingLogo.type === "image/svg+xml" ? "svg" : "png");
        const path = `account-${accountId}/logo-${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("branding")
          .upload(path, pendingLogo, {
            cacheControl: "3600",
            upsert: true,
            contentType: pendingLogo.type,
          });
        if (uploadError) {
          toast.error(t("uploadFailed"));
          return;
        }
        const {
          data: { publicUrl },
        } = supabase.storage.from("branding").getPublicUrl(path);
        nextLogoUrl = publicUrl;
      }

      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmedName, logo_url: nextLogoUrl, skin }),
      });
      if (!res.ok) {
        toast.error(t("saveFailed"));
        return;
      }

      await refreshProfile();
      setPendingLogo(null);
      setRemoveLogo(false);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-2xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />

      {profileLoading && !account ? (
        <Card>
          <CardContent className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("loading")}
          </CardContent>
        </Card>
      ) : (
        <form onSubmit={handleSave}>
          <Card>
            <CardContent className="space-y-6 pt-6">
              <div className="space-y-3">
                <Label className="text-foreground">{t("logoLabel")}</Label>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex h-16 w-40 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted/40 p-2">
                    {displayedLogo ? (
                      <img
                        src={displayedLogo}
                        alt=""
                        className="h-full w-auto max-w-full object-contain"
                      />
                    ) : hasCustomAccount ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground">
                          {effectiveName.charAt(0).toUpperCase()}
                        </span>
                        <span className="truncate text-sm font-semibold text-foreground">
                          {effectiveName}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <img
                          src="/brand/737-agency.png"
                          alt=""
                          className="h-8 w-8 shrink-0 rounded-lg object-contain"
                        />
                        <span className="text-sm font-semibold text-foreground">
                          {tSidebar("title")}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={LOGO_TYPES.join(",")}
                      className="hidden"
                      onChange={(e) => {
                        pickFile(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={disabled}
                    >
                      <Upload className="size-4" />
                      {displayedLogo ? t("changeLogo") : t("uploadLogo")}
                    </Button>
                    {displayedLogo ? (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={removeCurrentLogo}
                        disabled={disabled}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Trash2 className="size-4" />
                        {t("removeLogo")}
                      </Button>
                    ) : null}
                  </div>
                  <p className="w-full text-xs text-muted-foreground">
                    {t("logoHint")}
                  </p>
                </div>
              </div>

              <div className="max-w-md space-y-2">
                <Label htmlFor="brand-name" className="text-foreground">
                  {t("nameLabel")}
                </Label>
                <Input
                  id="brand-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("namePlaceholder")}
                  maxLength={80}
                  disabled={disabled}
                />
                <p className="text-xs text-muted-foreground">
                  {t("nameHint")}
                </p>
              </div>

              <div className="space-y-3">
                <Label className="text-foreground">{t("skinLabel")}</Label>
                <div
                  role="radiogroup"
                  aria-label={t("skinLabel")}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <SkinOption
                    active={skin === "default"}
                    title={t("skinDefault")}
                    description={t("skinDefaultDescription")}
                    onPick={() => setSkin("default")}
                    disabled={disabled}
                    preview={
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60">
                        <span className="size-3 rounded-full bg-primary" />
                      </span>
                    }
                  />
                  <SkinOption
                    active={skin === "dr_spider"}
                    title={t("skinDrSpider")}
                    description={t("skinDrSpiderDescription")}
                    onPick={() => setSkin("dr_spider")}
                    disabled={disabled}
                    preview={<DrSpiderPreview />}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("skinHint")}
                </p>
              </div>

              {!canEditSettings ? (
                <p className="rounded-md border border-border bg-muted p-3 text-xs text-muted-foreground">
                  {t("adminOnly")}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {canEditSettings ? (
            <div className="mt-4 flex justify-end">
              <Button type="submit" disabled={saving || profileLoading || !dirty}>
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t("saving")}
                  </>
                ) : (
                  t("save")
                )}
              </Button>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}

function SkinOption({
  active,
  title,
  description,
  preview,
  onPick,
  disabled,
}: {
  active: boolean;
  title: string;
  description: string;
  preview: React.ReactNode;
  onPick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onPick}
      disabled={disabled}
      className={cn(
        "rounded-lg border bg-card p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
        active
          ? "border-primary/60 ring-2 ring-primary/35"
          : "border-border hover:border-border hover:bg-muted/40",
      )}
    >
      <span className="flex items-start gap-3">
        {preview}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {title}
            {active ? (
              <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
            ) : null}
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
            {description}
          </span>
        </span>
      </span>
    </button>
  );
}

function DrSpiderPreview() {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#1d4ed8]"
    >
      <svg viewBox="0 0 40 40" className="size-8" aria-hidden>
        <g fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.8">
          <path d="M0 20h40M20 0v40M4 4l32 32M36 4L4 36" />
          <circle cx="20" cy="20" r="7" />
          <circle cx="20" cy="20" r="13" />
        </g>
        <circle cx="20" cy="22" r="4.2" fill="#d62828" />
        <g
          fill="none"
          stroke="#d62828"
          strokeLinecap="round"
          strokeWidth="1.2"
        >
          <path d="M17 19l-4-3M17 22h-5M18 25l-4 4M23 19l4-3M23 22h5M22 25l4 4" />
        </g>
        <circle cx="18" cy="21" r="0.9" fill="#fff" />
        <circle cx="22" cy="21" r="0.9" fill="#fff" />
      </svg>
    </span>
  );
}
