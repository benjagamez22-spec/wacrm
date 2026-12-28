"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  AlertCircle,
  ChevronDown,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  DEFAULT_TIMEZONE,
  DEFAULT_WORK_HOURS,
  addDays,
  formatLocalDateTime,
  localDateTimeToUtc,
  validateWorkHours,
  type WorkRange,
} from "@/lib/agenda/schedule";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { SettingsPanelHead } from "./settings-panel-head";

interface AgendaResourceRow {
  id: string;
  account_id: string;
  name: string;
  timezone: string;
  work_hours: WorkRange[];
  slot_step_min: number;
  min_notice_min: number;
  is_active: boolean;
  google_calendar_id: string | null;
}

interface GoogleCalendarOption {
  id: string;
  summary: string;
  primary: boolean;
  access_role: string | null;
  timezone: string | null;
}

interface AgendaServiceRow {
  id: string;
  account_id: string;
  name: string;
  duration_min: number;
  is_active: boolean;
}

interface AgendaBlockRow {
  id: string;
  resource_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  google_event_id: string | null;
}

const DAY_NUMBERS = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_KEYS: Record<number, string> = {
  0: "sun",
  1: "mon",
  2: "tue",
  3: "wed",
  4: "thu",
  5: "fri",
  6: "sat",
};
const TIMEZONES = [
  "America/Mexico_City",
  "America/Monterrey",
  "America/Cancun",
  "America/Tijuana",
  "America/New_York",
  "America/Los_Angeles",
  "America/Bogota",
  "America/Lima",
  "America/Argentina/Buenos_Aires",
  "America/Santiago",
  "Europe/Madrid",
  "UTC",
];
const selectClass =
  "h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60";
const smallTimeClass =
  "h-8 w-[112px] border-border bg-muted text-foreground focus-visible:border-primary focus-visible:ring-primary/20";

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

function banner(error: string) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-400">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      {error}
    </div>
  );
}

function WorkHoursEditor({
  value,
  onChange,
  disabled,
}: {
  value: WorkRange[];
  onChange: (next: WorkRange[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations("Settings.agenda");

  function entries(day: number) {
    return value
      .map((range, index) => ({ range, index }))
      .filter(({ range }) => range.day === day);
  }

  function update(index: number, field: "start" | "end", next: string) {
    onChange(
      value.map((range, i) =>
        i === index ? { ...range, [field]: next } : range,
      ),
    );
  }

  return (
    <div className="rounded-lg border border-border bg-muted/20">
      {DAY_NUMBERS.map((day, dayIndex) => {
        const label = t(`days.${DAY_KEYS[day]}`);
        const rows = entries(day);
        return (
          <div
            key={day}
            className={`grid gap-1.5 px-3 py-2.5 sm:grid-cols-[112px_minmax(0,1fr)] ${
              dayIndex > 0 ? "border-t border-border/60" : ""
            }`}
          >
            <div className="pt-1.5 text-sm font-medium text-foreground">
              {label}
            </div>
            <div className="space-y-2">
              {rows.length === 0 ? (
                <p className="py-1.5 text-xs text-muted-foreground">
                  {t("closed")}
                </p>
              ) : (
                rows.map(({ range, index }) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <Input
                      type="time"
                      value={range.start}
                      onChange={(e) => update(index, "start", e.target.value)}
                      disabled={disabled}
                      aria-label={`${label} ${t("startTime")}`}
                      className={smallTimeClass}
                    />
                    <span className="text-xs text-muted-foreground">–</span>
                    <Input
                      type="time"
                      value={range.end}
                      onChange={(e) => update(index, "end", e.target.value)}
                      disabled={disabled}
                      aria-label={`${label} ${t("endTime")}`}
                      className={smallTimeClass}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() =>
                        onChange(value.filter((_, i) => i !== index))
                      }
                      disabled={disabled}
                      aria-label={t("removeHours")}
                      title={t("removeHours")}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  onChange([...value, { day, start: "09:00", end: "18:00" }])
                }
                disabled={disabled}
              >
                <Plus />
                {t("addHours")}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ResourceForm({
  resource,
  accountId,
  canEdit,
  onDone,
  onCancel,
  googleCalendars,
  googleDefaultCalendarId,
  googleConnected,
  googleCalendarsLoading,
  allResources,
}: {
  resource: AgendaResourceRow | null;
  accountId: string;
  canEdit: boolean;
  onDone: () => void;
  onCancel?: () => void;
  googleCalendars: GoogleCalendarOption[];
  googleDefaultCalendarId: string | null;
  googleConnected: boolean;
  googleCalendarsLoading: boolean;
  allResources: AgendaResourceRow[];
}) {
  const t = useTranslations("Settings.agenda");
  const googleT = useTranslations("Agenda.google");
  const supabase = useMemo(() => createClient(), []);
  const isNew = !resource;
  const uid = resource?.id ?? "new-resource";

  const [name, setName] = useState(resource?.name ?? "");
  const [timezone, setTimezone] = useState(
    resource?.timezone ?? DEFAULT_TIMEZONE,
  );
  const [workHours, setWorkHours] = useState<WorkRange[]>(() =>
    resource
      ? validateWorkHours(resource.work_hours)
      : DEFAULT_WORK_HOURS.map((range) => ({ ...range })),
  );
  const [slotStep, setSlotStep] = useState(resource?.slot_step_min ?? 30);
  const [minNotice, setMinNotice] = useState(resource?.min_notice_min ?? 60);
  const [active, setActive] = useState(resource?.is_active ?? true);
  const [googleCalendarId, setGoogleCalendarId] = useState(
    resource?.google_calendar_id ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const disabled = saving || !canEdit;
  const defaultCalendarId =
    googleDefaultCalendarId === "primary"
      ? (googleCalendars.find((calendar) => calendar.primary)?.id ??
        "primary")
      : googleDefaultCalendarId;
  const usedByOtherResources = new Set(
    allResources
      .filter(
        (item) =>
          item.id !== resource?.id &&
          Boolean(item.google_calendar_id),
      )
      .map((item) => item.google_calendar_id as string),
  );
  const availableGoogleCalendars = googleCalendars.filter(
    (calendar) =>
      calendar.id !== defaultCalendarId &&
      !usedByOtherResources.has(calendar.id),
  );
  const currentGoogleCalendar = googleCalendars.find(
    (calendar) => calendar.id === googleCalendarId,
  );
  const showCurrentGoogleCalendar =
    Boolean(googleCalendarId) &&
    !availableGoogleCalendars.some(
      (calendar) => calendar.id === googleCalendarId,
    );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("resourceNameRequired"));
      return;
    }
    if (!isValidTimeZone(timezone)) {
      setError(t("resourceInvalid"));
      return;
    }
    if (
      !Number.isInteger(slotStep) ||
      slotStep < 5 ||
      slotStep > 240 ||
      !Number.isInteger(minNotice) ||
      minNotice < 0 ||
      minNotice > 20160
    ) {
      setError(t("resourceInvalid"));
      return;
    }
    if (workHours.some((range) => !range.start || !range.end || range.start >= range.end)) {
      setError(t("workHoursInvalid"));
      return;
    }
    const cleanedHours = validateWorkHours(workHours);
    if (cleanedHours.length !== workHours.length) {
      setError(t("workHoursInvalid"));
      return;
    }

    setSaving(true);
    try {
      const previousCalendarId = resource?.google_calendar_id ?? null;
      const nextCalendarId = googleCalendarId.trim() || null;
      const calendarChanged = previousCalendarId !== nextCalendarId;
      const payload = {
        name: trimmedName,
        timezone,
        work_hours: cleanedHours,
        slot_step_min: slotStep,
        min_notice_min: minNotice,
        is_active: active,
        google_calendar_id: nextCalendarId,
      };
      const query = resource
        ? supabase
            .from("agenda_resources")
            .update(payload)
            .eq("id", resource.id)
            .eq("account_id", accountId)
        : supabase
            .from("agenda_resources")
            .insert({ ...payload, account_id: accountId });
      const { error: saveError } = await query;
      if (saveError) {
        setError(
          saveError.message.includes("resource_calendar_is_default")
            ? t("resourceCalendarDefault")
            : saveError.message.includes("resource_calendar_in_use")
              ? t("resourceCalendarInUse")
              : saveError.code === "23505"
                ? t("resourceDuplicate")
                : saveError.code === "23514"
                  ? t("resourceInvalid")
                  : t("resourceSaveError"),
        );
        return;
      }
      toast.success(t("resourceSaved"));
      if (resource && calendarChanged && googleConnected) {
        void fetch("/api/integrations/google-calendar/sync", {
          method: "POST",
        }).catch(() => null);
      }
      onDone();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!resource) return;
    if (!window.confirm(t("confirmDeleteResource"))) return;
    setSaving(true);
    setError(null);
    try {
      const { error: deleteError } = await supabase
        .from("agenda_resources")
        .delete()
        .eq("id", resource.id)
        .eq("account_id", accountId);
      if (deleteError) {
        setError(t("resourceDeleteError"));
        return;
      }
      toast.success(t("resourceDeleted"));
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? banner(error) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${uid}-name`} className="text-foreground">
            {t("resourceName")}
          </Label>
          <Input
            id={`${uid}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("resourceNamePlaceholder")}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${uid}-timezone`} className="text-foreground">
            {t("timezone")}
          </Label>
          <Input
            id={`${uid}-timezone`}
            list="agenda-timezones"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t("timezoneHint")}</p>

      {canEdit ? (
        <div className="space-y-2">
          <Label
            htmlFor={`${uid}-google-calendar`}
            className="text-foreground"
          >
            {t("googleCalendar")}
          </Label>
          <select
            id={`${uid}-google-calendar`}
            value={googleCalendarId}
            onChange={(e) => setGoogleCalendarId(e.target.value)}
            disabled={disabled || googleCalendarsLoading}
            className={selectClass}
          >
            <option value="">{t("googleCalendarDefault")}</option>
            {availableGoogleCalendars.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.summary}
                {calendar.primary ? ` ${googleT("primarySuffix")}` : ""}
              </option>
            ))}
            {showCurrentGoogleCalendar ? (
              <option value={googleCalendarId}>
                {currentGoogleCalendar?.summary ?? googleCalendarId}
              </option>
            ) : null}
          </select>
          <p className="text-xs text-muted-foreground">
            {googleConnected
              ? t("googleCalendarHint")
              : t("googleCalendarNotConnected")}
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${uid}-slot`} className="text-foreground">
            {t("slotStep")}
          </Label>
          <Input
            id={`${uid}-slot`}
            type="number"
            min={5}
            max={240}
            step={5}
            value={slotStep}
            onChange={(e) => setSlotStep(Number(e.target.value))}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${uid}-notice`} className="text-foreground">
            {t("minNotice")}
          </Label>
          <Input
            id={`${uid}-notice`}
            type="number"
            min={0}
            max={20160}
            step={15}
            value={minNotice}
            onChange={(e) => setMinNotice(Number(e.target.value))}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-foreground">{t("workHours")}</Label>
        <WorkHoursEditor
          value={workHours}
          onChange={setWorkHours}
          disabled={disabled}
        />
      </div>

      <label className="flex w-fit items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          disabled={disabled}
          className="size-4 accent-primary"
        />
        {active ? t("active") : t("inactive")}
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {!isNew ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleDelete()}
              disabled={disabled}
            >
              <Trash2 />
              {t("resourceDelete")}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
              disabled={saving}
            >
              {t("cancel")}
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={disabled}>
            {saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {t("saving")}
              </>
            ) : (
              t("saveResource")
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}

function ServiceForm({
  service,
  accountId,
  canEdit,
  onDone,
  onCancel,
}: {
  service: AgendaServiceRow | null;
  accountId: string;
  canEdit: boolean;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("Settings.agenda");
  const supabase = useMemo(() => createClient(), []);
  const isNew = !service;
  const uid = service?.id ?? "new-service";

  const [name, setName] = useState(service?.name ?? "");
  const [duration, setDuration] = useState(service?.duration_min ?? 30);
  const [active, setActive] = useState(service?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = saving || !canEdit;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("serviceNameRequired"));
      return;
    }
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
      setError(t("serviceInvalid"));
      return;
    }
    setSaving(true);
    try {
      const payload = { name: trimmedName, duration_min: duration, is_active: active };
      const query = service
        ? supabase
            .from("agenda_services")
            .update(payload)
            .eq("id", service.id)
            .eq("account_id", accountId)
        : supabase
            .from("agenda_services")
            .insert({ ...payload, account_id: accountId });
      const { error: saveError } = await query;
      if (saveError) {
        setError(
          saveError.code === "23505"
            ? t("serviceDuplicate")
            : saveError.code === "23514"
              ? t("serviceInvalid")
              : t("serviceSaveError"),
        );
        return;
      }
      toast.success(t("serviceSaved"));
      onDone();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!service) return;
    if (!window.confirm(t("confirmDeleteService"))) return;
    setSaving(true);
    setError(null);
    try {
      const { error: deleteError } = await supabase
        .from("agenda_services")
        .delete()
        .eq("id", service.id)
        .eq("account_id", accountId);
      if (deleteError) {
        setError(t("serviceDeleteError"));
        return;
      }
      toast.success(t("serviceDeleted"));
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? banner(error) : null}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <div className="space-y-2">
          <Label htmlFor={`${uid}-name`} className="text-foreground">
            {t("serviceName")}
          </Label>
          <Input
            id={`${uid}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("serviceNamePlaceholder")}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${uid}-duration`} className="text-foreground">
            {t("duration")}
          </Label>
          <Input
            id={`${uid}-duration`}
            type="number"
            min={5}
            max={480}
            step={5}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>
      </div>
      <label className="flex w-fit items-center gap-2 text-sm text-foreground">
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
          disabled={disabled}
          className="size-4 accent-primary"
        />
        {active ? t("active") : t("inactive")}
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {!isNew ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleDelete()}
              disabled={disabled}
            >
              <Trash2 />
              {t("serviceDelete")}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
              disabled={saving}
            >
              {t("cancel")}
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={disabled}>
            {saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {t("saving")}
              </>
            ) : (
              t("saveService")
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}

function BlockForm({
  resources,
  accountId,
  canEdit,
  onDone,
  onCancel,
}: {
  resources: AgendaResourceRow[];
  accountId: string;
  canEdit: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("Settings.agenda");
  const supabase = useMemo(() => createClient(), []);
  const first = resources[0];
  const firstTimezone = first?.timezone ?? DEFAULT_TIMEZONE;
  const tomorrow = addDays(
    formatLocalDateTime(new Date(), firstTimezone).date,
    1,
  );

  const [resourceId, setResourceId] = useState(first?.id ?? "");
  const [startDate, setStartDate] = useState(tomorrow);
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState(tomorrow);
  const [endTime, setEndTime] = useState("10:00");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = saving || !canEdit;

  const selectedResource = resources.find((r) => r.id === resourceId) ?? null;
  const timezone = selectedResource?.timezone ?? firstTimezone;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!selectedResource) {
      setError(t("blockNoResource"));
      return;
    }
    if (!startDate || !startTime || !endDate || !endTime) {
      setError(t("blockInvalidDate"));
      return;
    }
    let startsAt: Date;
    let endsAt: Date;
    try {
      startsAt = localDateTimeToUtc(startDate, startTime, timezone);
      endsAt = localDateTimeToUtc(endDate, endTime, timezone);
    } catch {
      setError(t("blockInvalidDate"));
      return;
    }
    if (!(endsAt.getTime() > startsAt.getTime())) {
      setError(t("blockInvalidRange"));
      return;
    }

    setSaving(true);
    try {
      const { error: saveError } = await supabase.from("agenda_blocks").insert({
        account_id: accountId,
        resource_id: selectedResource.id,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        reason: reason.trim() || null,
        google_event_id: null,
      });
      if (saveError) {
        setError(t("blockSaveError"));
        return;
      }
      toast.success(t("blockSaved"));
      onDone();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form onSubmit={handleSubmit}>
        <CardContent className="space-y-4 pt-6">
        {error ? banner(error) : null}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <Label htmlFor="new-block-resource" className="text-foreground">
              {t("blockResource")}
            </Label>
            <select
              id="new-block-resource"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
              disabled={disabled}
              className={selectClass}
            >
              {resources.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="new-block-start-date" className="text-foreground">
              {t("startDate")}
            </Label>
            <Input
              id="new-block-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              disabled={disabled}
              className="bg-muted text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-block-start-time" className="text-foreground">
              {t("startTime")}
            </Label>
            <Input
              id="new-block-start-time"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              disabled={disabled}
              className="bg-muted text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-block-end-date" className="text-foreground">
              {t("endDate")}
            </Label>
            <Input
              id="new-block-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              disabled={disabled}
              className="bg-muted text-foreground"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-block-end-time" className="text-foreground">
              {t("endTime")}
            </Label>
            <Input
              id="new-block-end-time"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              disabled={disabled}
              className="bg-muted text-foreground"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-block-reason" className="text-foreground">
            {t("reasonLabel")}
          </Label>
          <Input
            id="new-block-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("reasonPlaceholder")}
            disabled={disabled}
            className="bg-muted text-foreground"
          />
        </div>

        <p className="text-xs text-muted-foreground">{t("blockLiveHint")}</p>

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={saving}
          >
            {t("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={disabled}>
            {saving ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {t("saving")}
              </>
            ) : (
              t("saveBlock")
            )}
          </Button>
        </div>
        </CardContent>
      </form>
    </Card>
  );
}

function formatBlockRange(
  startsAt: string,
  endsAt: string,
  timezone: string,
  locale: string,
): string {
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  });
  return `${formatter.format(new Date(startsAt))} – ${formatter.format(
    new Date(endsAt),
  )}`;
}

export function AgendaSettings() {
  const t = useTranslations("Settings.agenda");
  const locale = useLocale();
  const supabase = useMemo(() => createClient(), []);
  const { accountId, canEditSettings, profileLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [resources, setResources] = useState<AgendaResourceRow[]>([]);
  const [services, setServices] = useState<AgendaServiceRow[]>([]);
  const [blocks, setBlocks] = useState<AgendaBlockRow[]>([]);
  const [addingResource, setAddingResource] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [addingBlock, setAddingBlock] = useState(false);
  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendarOption[]>([]);
  const [googleDefaultCalendarId, setGoogleDefaultCalendarId] = useState<string | null>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleCalendarsLoading, setGoogleCalendarsLoading] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!accountId) return;
      if (!silent) setLoading(true);
      setError(false);
      const now = new Date().toISOString();
      const [resourcesRes, servicesRes, blocksRes] = await Promise.all([
        supabase
          .from("agenda_resources")
          .select("*")
          .eq("account_id", accountId)
          .order("created_at", { ascending: true }),
        supabase
          .from("agenda_services")
          .select("*")
          .eq("account_id", accountId)
          .order("created_at", { ascending: true }),
        supabase
          .from("agenda_blocks")
          .select(
            "id, resource_id, starts_at, ends_at, reason, google_event_id",
          )
          .eq("account_id", accountId)
          .gte("ends_at", now)
          .order("starts_at", { ascending: true }),
      ]);
      if (resourcesRes.error || servicesRes.error || blocksRes.error) {
        setError(true);
        setLoading(false);
        return;
      }
      setResources((resourcesRes.data ?? []) as AgendaResourceRow[]);
      setServices((servicesRes.data ?? []) as AgendaServiceRow[]);
      setBlocks((blocksRes.data ?? []) as AgendaBlockRow[]);
      setLoading(false);
    },
    [accountId, supabase],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const reload = useCallback(() => {
    void load(true);
  }, [load]);

  const loadGoogleCalendars = useCallback(async () => {
    if (!accountId || !canEditSettings) return;
    setGoogleCalendarsLoading(true);
    try {
      const statusRes = await fetch("/api/integrations/google-calendar/status", {
        cache: "no-store",
      });
      const statusJson = (await statusRes.json().catch(() => null)) as
        | { data?: { connected?: boolean; calendar_id?: string | null } }
        | null;
      const connected = Boolean(statusJson?.data?.connected);
      setGoogleConnected(connected);
      setGoogleDefaultCalendarId(statusJson?.data?.calendar_id ?? null);
      if (!connected) {
        setGoogleCalendars([]);
        return;
      }
      const calendarsRes = await fetch(
        "/api/integrations/google-calendar/calendars",
        { cache: "no-store" },
      );
      const calendarsJson = (await calendarsRes.json().catch(() => null)) as
        | { data?: { calendars?: GoogleCalendarOption[] } }
        | null;
      if (calendarsRes.ok) {
        setGoogleCalendars(calendarsJson?.data?.calendars ?? []);
      } else {
        setGoogleCalendars([]);
      }
    } catch {
      setGoogleConnected(false);
      setGoogleDefaultCalendarId(null);
      setGoogleCalendars([]);
    } finally {
      setGoogleCalendarsLoading(false);
    }
  }, [accountId, canEditSettings]);

  useEffect(() => {
    void loadGoogleCalendars();
  }, [loadGoogleCalendars]);

  const canEdit = canEditSettings && !!accountId;
  const resourceMap = useMemo(
    () => new Map(resources.map((resource) => [resource.id, resource])),
    [resources],
  );
  const activeResources = useMemo(
    () => resources.filter((resource) => resource.is_active),
    [resources],
  );
  const readOnly = !canEdit;

  async function deleteBlock(block: AgendaBlockRow) {
    if (!accountId) return;
    if (!window.confirm(t("confirmDeleteBlock"))) return;
    const { error: deleteError } = await supabase
      .from("agenda_blocks")
      .delete()
      .eq("id", block.id)
      .eq("account_id", accountId);
    if (deleteError) {
      toast.error(t("blockDeleteError"));
      return;
    }
    toast.success(t("blockDeleted"));
    reload();
  }

  return (
    <section className="max-w-3xl animate-in fade-in-50 duration-200">
      <SettingsPanelHead title={t("title")} description={t("description")} />
      <datalist id="agenda-timezones">
        {TIMEZONES.map((timezone) => (
          <option key={timezone} value={timezone} />
        ))}
      </datalist>

      {profileLoading || loading ? (
        <Card>
          <CardContent className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("loading")}
          </CardContent>
        </Card>
      ) : error || !accountId ? (
        <Card>
          <CardContent className="flex items-start gap-2 p-5 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {t("loadError")}
          </CardContent>
        </Card>
      ) : (
        <>
          {readOnly ? (
            <Card className="mb-5">
              <CardContent className="p-4 text-sm text-muted-foreground">
                {t("readOnly")}
              </CardContent>
            </Card>
          ) : null}

          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("resourcesTitle")}
                </h3>
                <p className="mt-1 max-w-[62ch] text-xs text-muted-foreground">
                  {t("resourcesDescription")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setAddingResource(true)}
                disabled={readOnly}
              >
                <Plus />
                {t("addResource")}
              </Button>
            </div>

            {resources.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-5 text-sm">
                <p className="font-medium text-foreground">{t("noResources")}</p>
                <p className="mt-1 text-muted-foreground">
                  {t("noResourcesDescription")}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {resources.map((resource) => (
                  <details
                    key={resource.id}
                    className="group rounded-xl border border-border bg-card"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
                      <span className="font-medium text-foreground">
                        {resource.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {resource.timezone}
                      </span>
                      <Badge
                        variant={resource.is_active ? "secondary" : "outline"}
                        className="ml-auto"
                      >
                        {resource.is_active ? t("active") : t("inactive")}
                      </Badge>
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="border-t border-border p-4">
                      <ResourceForm
                        resource={resource}
                        accountId={accountId}
                        canEdit={canEdit}
                        onDone={reload}
                        googleCalendars={googleCalendars}
                        googleDefaultCalendarId={googleDefaultCalendarId}
                        googleConnected={googleConnected}
                        googleCalendarsLoading={googleCalendarsLoading}
                        allResources={resources}
                      />
                    </div>
                  </details>
                ))}
              </div>
            )}

            {addingResource ? (
              <Card>
                <CardContent className="pt-6">
                  <ResourceForm
                    resource={null}
                    accountId={accountId}
                    canEdit={canEdit}
                    onDone={() => {
                      setAddingResource(false);
                      reload();
                    }}
                    onCancel={() => setAddingResource(false)}
                    googleCalendars={googleCalendars}
                    googleDefaultCalendarId={googleDefaultCalendarId}
                    googleConnected={googleConnected}
                    googleCalendarsLoading={googleCalendarsLoading}
                    allResources={resources}
                  />
                </CardContent>
              </Card>
            ) : null}
          </div>

          <div className="mt-7 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("servicesTitle")}
                </h3>
                <p className="mt-1 max-w-[62ch] text-xs text-muted-foreground">
                  {t("servicesDescription")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setAddingService(true)}
                disabled={readOnly}
              >
                <Plus />
                {t("addService")}
              </Button>
            </div>

            {services.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-5 text-sm">
                <p className="font-medium text-foreground">{t("noServices")}</p>
                <p className="mt-1 text-muted-foreground">
                  {t("noServicesDescription")}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {services.map((service) => (
                  <details
                    key={service.id}
                    className="group rounded-xl border border-border bg-card"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
                      <span className="font-medium text-foreground">
                        {service.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {service.duration_min} min
                      </span>
                      <Badge
                        variant={service.is_active ? "secondary" : "outline"}
                        className="ml-auto"
                      >
                        {service.is_active ? t("active") : t("inactive")}
                      </Badge>
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="border-t border-border p-4">
                      <ServiceForm
                        service={service}
                        accountId={accountId}
                        canEdit={canEdit}
                        onDone={reload}
                      />
                    </div>
                  </details>
                ))}
              </div>
            )}

            {addingService ? (
              <Card>
                <CardContent className="pt-6">
                  <ServiceForm
                    service={null}
                    accountId={accountId}
                    canEdit={canEdit}
                    onDone={() => {
                      setAddingService(false);
                      reload();
                    }}
                    onCancel={() => setAddingService(false)}
                  />
                </CardContent>
              </Card>
            ) : null}
          </div>

          <div className="mt-7 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("blocksTitle")}
                </h3>
                <p className="mt-1 max-w-[62ch] text-xs text-muted-foreground">
                  {t("blocksDescription")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setAddingBlock(true)}
                disabled={readOnly || activeResources.length === 0}
              >
                <Plus />
                {t("addBlock")}
              </Button>
            </div>

            {blocks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                {t("noBlocks")}
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-card">
                {blocks.map((block, index) => {
                  const resource = resourceMap.get(block.resource_id);
                  const timezone = resource?.timezone ?? DEFAULT_TIMEZONE;
                  return (
                    <div
                      key={block.id}
                      className={`flex flex-wrap items-center gap-3 p-4 ${
                        index > 0 ? "border-t border-border" : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-foreground">
                            {resource?.name ?? t("blockResource")}
                          </p>
                          {block.google_event_id ? (
                            <Badge
                              variant="outline"
                              title={t("blockFromGoogleHint")}
                            >
                              {t("blockFromGoogle")}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatBlockRange(
                            block.starts_at,
                            block.ends_at,
                            timezone,
                            locale,
                          )}
                          {block.reason ? ` · ${block.reason}` : ""}
                        </p>
                      </div>
                      {!block.google_event_id ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => void deleteBlock(block)}
                          disabled={readOnly}
                          aria-label={t("blockDelete")}
                          title={t("blockDelete")}
                        >
                          <Trash2 />
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            {addingBlock ? (
              <BlockForm
                resources={activeResources}
                accountId={accountId}
                canEdit={canEdit}
                onDone={() => {
                  setAddingBlock(false);
                  reload();
                }}
                onCancel={() => setAddingBlock(false)}
              />
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
