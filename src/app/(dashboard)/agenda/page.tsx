"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { useCan } from "@/hooks/use-can";
import { CreateAppointmentDialog } from "@/components/agenda/create-appointment-dialog";
import { CancelAppointmentDialog } from "@/components/agenda/cancel-appointment-dialog";
import { RescheduleAppointmentDialog } from "@/components/agenda/reschedule-appointment-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertCircle,
  CalendarClock,
  CalendarDays,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_TIMEZONE,
  addDays,
  formatLocalDateTime,
  localDateTimeToUtc,
} from "@/lib/agenda/schedule";

interface AppointmentRow {
  id: string;
  resource_id: string;
  contact_id: string;
  service: string;
  starts_at: string;
  ends_at: string;
  status: string;
  notes: string | null;
}

interface ResourceRow {
  id: string;
  name: string;
  timezone: string;
}

interface ContactRow {
  id: string;
  name: string | null;
  phone: string | null;
}

interface BlockRow {
  id: string;
  resource_id: string;
  starts_at: string;
  ends_at: string;
  reason: string | null;
  google_event_id: string | null;
}

interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  can_manage: boolean;
  google_email: string | null;
  calendar_id: string | null;
  calendar_summary: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}

interface GoogleCalendarOption {
  id: string;
  summary: string;
  primary: boolean;
}

type AgendaItem =
  | { kind: "appointment"; startsAt: string; appointment: AppointmentRow }
  | { kind: "block"; startsAt: string; block: BlockRow };

type AgendaNotice = { kind: "success" | "error"; text: string };

function dayLabel(date: string, locale: string): string {
  const label = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
  return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
}

export default function AgendaPage() {
  const supabase = useMemo(() => createClient(), []);
  const t = useTranslations("Agenda");
  const locale = useLocale();
  const canCreate = useCan("send-messages");
  const [createOpen, setCreateOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<AppointmentRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AppointmentRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [contacts, setContacts] = useState<Record<string, ContactRow>>({});
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [today, setToday] = useState("");
  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [googleStatus, setGoogleStatus] = useState<GoogleCalendarStatus | null>(null);
  const [googleLoading, setGoogleLoading] = useState(true);
  const [calendars, setCalendars] = useState<GoogleCalendarOption[]>([]);
  const [calendarsLoading, setCalendarsLoading] = useState(false);
  const [calendarsError, setCalendarsError] = useState<string | null>(null);
  const [calendarChoice, setCalendarChoice] = useState("");
  const [changingCalendar, setChangingCalendar] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<AgendaNotice | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: resourceRows, error: resourceError } = await supabase
        .from("agenda_resources")
        .select("id, name, timezone")
        .eq("is_active", true)
        .order("name");
      if (resourceError) throw resourceError;
      const activeResources = (resourceRows ?? []) as ResourceRow[];
      const tz = activeResources[0]?.timezone ?? DEFAULT_TIMEZONE;
      const todayDate = formatLocalDateTime(new Date(), tz).date;
      const fromIso = localDateTimeToUtc(todayDate, "00:00", tz).toISOString();
      const toIso = localDateTimeToUtc(addDays(todayDate, 31), "00:00", tz).toISOString();

      const { data: appointmentRows, error: appointmentError } = await supabase
        .from("appointments")
        .select("id, resource_id, contact_id, service, starts_at, ends_at, status, notes")
        .gte("starts_at", fromIso)
        .lt("starts_at", toIso)
        .in("status", ["scheduled", "rescheduled"])
        .order("starts_at", { ascending: true });
      if (appointmentError) throw appointmentError;
      const rows = (appointmentRows ?? []) as AppointmentRow[];

      const { data: blockRows, error: blockError } = await supabase
        .from("agenda_blocks")
        .select("id, resource_id, starts_at, ends_at, reason, google_event_id")
        .gte("starts_at", fromIso)
        .lt("starts_at", toIso)
        .order("starts_at", { ascending: true });
      if (blockError) throw blockError;

      const contactIds = [...new Set(rows.map((r) => r.contact_id))];
      const contactMap: Record<string, ContactRow> = {};
      if (contactIds.length > 0) {
        const { data: contactRows, error: contactError } = await supabase
          .from("contacts")
          .select("id, name, phone")
          .in("id", contactIds);
        if (contactError) throw contactError;
        for (const c of (contactRows ?? []) as ContactRow[]) {
          contactMap[c.id] = c;
        }
      }

      setResources(activeResources);
      setContacts(contactMap);
      setAppointments(rows);
      setBlocks((blockRows ?? []) as BlockRow[]);
      setTimezone(tz);
      setToday(todayDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  const loadGoogleStatus = useCallback(async () => {
    setGoogleLoading(true);
    try {
      const res = await fetch("/api/integrations/google-calendar/status", {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: GoogleCalendarStatus;
      };
      setGoogleStatus(res.ok && json.data ? json.data : null);
    } catch {
      setGoogleStatus(null);
    } finally {
      setGoogleLoading(false);
    }
  }, []);

  const loadCalendars = useCallback(async (currentId: string | null) => {
    setCalendarsLoading(true);
    setCalendarsError(null);
    try {
      const res = await fetch("/api/integrations/google-calendar/calendars", {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: { calendars?: GoogleCalendarOption[] };
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Could not load Google calendars.");
      }
      const list = json.data?.calendars ?? [];
      setCalendars(list);
      const primary = list.find((calendar) => calendar.primary);
      setCalendarChoice(
        currentId === "primary" ? primary?.id ?? "" : currentId ?? ""
      );
    } catch (err) {
      setCalendars([]);
      setCalendarsError(
        err instanceof Error ? err.message : "Could not load Google calendars."
      );
    } finally {
      setCalendarsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!googleStatus?.connected || !googleStatus.can_manage) {
      setCalendars([]);
      setCalendarsError(null);
      setCalendarsLoading(false);
      setCalendarChoice("");
      return;
    }
    void loadCalendars(googleStatus.calendar_id ?? null);
  }, [googleStatus, loadCalendars]);

  useEffect(() => {
    void load();
    void loadGoogleStatus();
  }, [load, loadGoogleStatus]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const google = params.get("google");
    if (!google) return;
    if (google === "connected") {
      setNotice({
        kind: "success",
        text: t("notices.connected"),
      });
    } else if (google === "error") {
      const reason = params.get("reason");
      const messages: Record<string, string> = {
        denied: t("notices.denied"),
        state: t("notices.stateExpired"),
        session: t("notices.sessionChanged"),
        exchange: t("notices.exchangeFailed"),
        save: t("notices.saveFailed"),
        callback: t("notices.callbackFailed"),
      };
      setNotice({
        kind: "error",
        text: messages[reason ?? ""] ?? t("notices.connectError"),
      });
    }
    params.delete("google");
    params.delete("reason");
    const qs = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`
    );
  }, [t]);

  async function syncNow() {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/integrations/google-calendar/sync", {
        method: "POST",
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { pulled?: number };
      };
      if (!res.ok) {
        throw new Error(json.error ?? t("notices.syncError"));
      }
      await Promise.all([load(), loadGoogleStatus()]);
      setNotice({
        kind: "success",
        text: t("notices.syncComplete", { count: json.data?.pulled ?? 0 }),
      });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : t("notices.syncError"),
      });
    } finally {
      setSyncing(false);
    }
  }

  async function disconnectGoogle() {
    if (
      !window.confirm(
        t("notices.disconnectConfirm")
      )
    ) {
      return;
    }
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/integrations/google-calendar/connection", {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? t("notices.disconnectError"));
      }
      await Promise.all([load(), loadGoogleStatus()]);
      setNotice({ kind: "success", text: t("notices.disconnected") });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : t("notices.disconnectError"),
      });
    } finally {
      setSyncing(false);
    }
  }

  const currentCalendarId =
    googleStatus?.calendar_id === "primary"
      ? calendars.find((calendar) => calendar.primary)?.id ?? ""
      : googleStatus?.calendar_id ?? "";

  async function changeCalendar() {
    if (!googleStatus || !calendarChoice || calendarChoice === currentCalendarId) {
      return;
    }
    const selected = calendars.find((calendar) => calendar.id === calendarChoice);
    if (
      !window.confirm(
        t("notices.changeConfirm", {
          calendar: selected?.summary ?? t("notices.thisCalendar"),
        })
      )
    ) {
      return;
    }
    setChangingCalendar(true);
    setNotice(null);
    try {
      const res = await fetch("/api/integrations/google-calendar/connection", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendar_id: calendarChoice }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: {
          moved?: number;
          calendar_summary?: string | null;
          errors?: string[];
        };
      };
      if (!res.ok) {
        throw new Error(json.error ?? t("notices.changeError"));
      }
      await Promise.all([load(), loadGoogleStatus()]);
      const errors = json.data?.errors ?? [];
      const moved = json.data?.moved ?? 0;
      setNotice({
        kind: errors.length ? "error" : "success",
        text: errors.length
          ? t("notices.changeWarning", { errors: errors.join(" ").slice(0, 300) })
          : t("notices.changed", {
              calendar:
                json.data?.calendar_summary ??
                selected?.summary ??
                t("notices.changeCalendarFallback"),
              count: moved,
            }),
      });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : t("notices.changeError"),
      });
    } finally {
      setChangingCalendar(false);
    }
  }

  const groups = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const appointment of appointments) {
      const date = formatLocalDateTime(
        new Date(appointment.starts_at),
        timezone
      ).date;
      const item: AgendaItem = {
        kind: "appointment",
        startsAt: appointment.starts_at,
        appointment,
      };
      const list = map.get(date);
      if (list) list.push(item);
      else map.set(date, [item]);
    }
    for (const block of blocks) {
      const date = formatLocalDateTime(new Date(block.starts_at), timezone).date;
      const item: AgendaItem = {
        kind: "block",
        startsAt: block.starts_at,
        block,
      };
      const list = map.get(date);
      if (list) list.push(item);
      else map.set(date, [item]);
    }
    for (const items of map.values()) {
      items.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [appointments, blocks, timezone]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {t("pageTitle")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("pageDescription")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("newAppointment")}
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() => {
              void load();
              void loadGoogleStatus();
            }}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {t("refresh")}
          </Button>
        </div>
      </div>

      {error && (
        <Card>
          <CardContent className="flex items-center gap-2 py-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            {error}
          </CardContent>
        </Card>
      )}

      {notice && (
        <Card>
          <CardContent
            className={`flex items-center gap-2 py-4 text-sm ${
              notice.kind === "error" ? "text-destructive" : "text-foreground"
            }`}
          >
            {notice.kind === "error" ? (
              <AlertCircle className="h-4 w-4" />
            ) : (
              <CalendarDays className="h-4 w-4" />
            )}
            {notice.text}
          </CardContent>
        </Card>
      )}

      {googleLoading ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("loadingGoogle")}
          </CardContent>
        </Card>
      ) : googleStatus ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">
                  {t("google.title")}
                </p>
                <Badge variant={googleStatus.connected ? "secondary" : "outline"}>
                  {googleStatus.connected ? t("google.connected") : t("google.notConnected")}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {googleStatus.connected
                  ? `${t("google.connectedAs", {
                      email: googleStatus.google_email ?? t("google.googleAccount"),
                    })}${!googleStatus.can_manage && googleStatus.calendar_summary ? ` · ${googleStatus.calendar_summary}` : ""}`
                  : googleStatus.configured
                    ? t("google.connectHint")
                    : t("google.oauthMissing")}
              </p>
              {googleStatus.connected && googleStatus.can_manage && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t("google.calendar")}</span>
                  {calendarsLoading ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {t("google.loadingCalendars")}
                    </span>
                  ) : calendars.length > 0 ? (
                    <>
                      <select
                        aria-label="Google Calendar"
                        value={calendarChoice}
                        onChange={(event) => setCalendarChoice(event.target.value)}
                        disabled={changingCalendar || syncing}
                        className="h-8 max-w-[340px] rounded-lg border border-border bg-muted px-2 text-xs text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {calendars.map((calendar) => (
                          <option key={calendar.id} value={calendar.id}>
                            {calendar.summary}
                            {calendar.primary ? t("google.primarySuffix") : ""}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void changeCalendar()}
                        disabled={
                          changingCalendar ||
                          syncing ||
                          !calendarChoice ||
                          calendarChoice === currentCalendarId
                        }
                      >
                        {changingCalendar ? t("google.changing") : t("google.change")}
                      </Button>
                    </>
                  ) : calendarsError ? (
                    <span className="text-xs text-destructive">{calendarsError}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {t("google.noWritableCalendars")}
                    </span>
                  )}
                </div>
              )}
              {googleStatus.connected && googleStatus.last_sync_at && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("google.lastSync", {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(googleStatus.last_sync_at)),
                  })}
                </p>
              )}
              {googleStatus.last_error && (
                <p className="mt-1 text-xs text-destructive">
                  {googleStatus.last_error}
                </p>
              )}
            </div>
            {googleStatus.can_manage ? (
              <div className="flex flex-wrap items-center gap-2">
                {googleStatus.connected ? (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => void syncNow()}
                      disabled={syncing || changingCalendar}
                    >
                      {syncing ? t("google.syncing") : t("google.syncNow")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => void disconnectGoogle()}
                      disabled={syncing || changingCalendar}
                    >
                      {t("google.disconnect")}
                    </Button>
                  </>
                ) : googleStatus.configured ? (
                  <a
                    href="/api/integrations/google-calendar/connect"
                    className={buttonVariants({ size: "sm" })}
                  >
                    {t("google.connect")}
                  </a>
                ) : null}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                {googleStatus.connected
                  ? t("google.managedByAdmin")
                  : t("google.askAdmin")}
              </span>
            )}
          </CardContent>
        </Card>
      ) : null}

      {loading && appointments.length === 0 && blocks.length === 0 ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("loadingAppointments")}
          </CardContent>
        </Card>
      ) : appointments.length === 0 && blocks.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <CalendarDays className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">{t("noAppointments")}</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {t("noAppointmentsDescription")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          {groups.map(([date, items]) => (
            <div key={date} className="space-y-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <h3 className="text-sm font-semibold text-foreground">
                  {date === today ? t("today") : dayLabel(date, locale)}
                </h3>
                <Badge variant="secondary">{items.length}</Badge>
              </div>
              <Card>
                <CardContent className="divide-y divide-border p-0">
                  {items.map((item) => {
                    if (item.kind === "block") {
                      const block = item.block;
                      const start = formatLocalDateTime(
                        new Date(block.starts_at),
                        timezone
                      );
                      const end = formatLocalDateTime(
                        new Date(block.ends_at),
                        timezone
                      );
                      const resource = resources.find(
                        (r) => r.id === block.resource_id
                      );
                      const isGoogle = Boolean(block.google_event_id);
                      const allDay =
                        start.time === "00:00" &&
                        end.time === "00:00" &&
                        start.date !== end.date;
                      return (
                        <div
                          key={`block-${block.id}`}
                          className="flex flex-wrap items-center gap-3 px-4 py-3"
                        >
                          <div className="flex w-20 shrink-0 items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                            <span className="font-mono text-sm text-foreground">
                              {allDay ? t("allDay") : start.time}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {block.reason?.trim() ||
                                (isGoogle ? t("googleEvent") : t("blocked"))}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {resource ? resource.name : t("agendaFallback")}
                              {!allDay ? ` · ${t("until", { time: end.time })}` : ""}
                            </p>
                          </div>
                          <Badge variant={isGoogle ? "outline" : "secondary"}>
                            {isGoogle ? t("google.title") : t("blocked")}
                          </Badge>
                        </div>
                      );
                    }

                    const appointment = item.appointment;
                    const start = formatLocalDateTime(
                      new Date(appointment.starts_at),
                      timezone
                    );
                    const end = formatLocalDateTime(
                      new Date(appointment.ends_at),
                      timezone
                    );
                    const contact = contacts[appointment.contact_id];
                    const resource = resources.find(
                      (r) => r.id === appointment.resource_id
                    );
                    return (
                      <div
                        key={appointment.id}
                        className="flex flex-wrap items-center gap-3 px-4 py-3"
                      >
                        <div className="flex w-20 shrink-0 items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                          <span className="font-mono text-sm text-foreground">
                            {start.time}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {contact?.name ?? contact?.phone ?? t("unknownContact")}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {appointment.service}
                            {resource ? ` · ${resource.name}` : ""} · {t("until", { time: end.time })}
                          </p>
                        </div>
                        <Badge
                          variant={
                            appointment.status === "rescheduled"
                              ? "outline"
                              : "secondary"
                          }
                        >
                          {appointment.status === "rescheduled"
                            ? t("statusRescheduled")
                            : t("statusScheduled")}
                        </Badge>
                        {canCreate ? (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setRescheduleTarget(appointment)}
                            >
                              <CalendarClock />
                              {t("rescheduleButton")}
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setCancelTarget(appointment)}
                            >
                              <XCircle />
                              {t("cancel.button")}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}

      {canCreate ? (
        <CreateAppointmentDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={() => {
            void load();
          }}
        />
      ) : null}

      {canCreate && rescheduleTarget ? (
        <RescheduleAppointmentDialog
          appointment={rescheduleTarget}
          resource={
            resources.find((r) => r.id === rescheduleTarget.resource_id) ?? null
          }
          contactName={
            contacts[rescheduleTarget.contact_id]?.name ??
            contacts[rescheduleTarget.contact_id]?.phone ??
            null
          }
          onClose={() => setRescheduleTarget(null)}
          onDone={() => {
            void load();
          }}
        />
      ) : null}

      {canCreate && cancelTarget ? (
        <CancelAppointmentDialog
          appointment={cancelTarget}
          resource={
            resources.find((r) => r.id === cancelTarget.resource_id) ?? null
          }
          contactName={
            contacts[cancelTarget.contact_id]?.name ??
            contacts[cancelTarget.contact_id]?.phone ??
            null
          }
          onClose={() => setCancelTarget(null)}
          onDone={() => {
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
