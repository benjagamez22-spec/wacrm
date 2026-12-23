"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertCircle,
  CalendarDays,
  Clock,
  Loader2,
  RefreshCw,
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

function dayLabel(date: string, today: string): string {
  if (date === today) return "Today";
  const label = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
  return label;
}

export default function AgendaPage() {
  const supabase = useMemo(() => createClient(), []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [contacts, setContacts] = useState<Record<string, ContactRow>>({});
  const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
  const [today, setToday] = useState("");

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
      setTimezone(tz);
      setToday(todayDate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la agenda.");
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, AppointmentRow[]>();
    for (const appointment of appointments) {
      const date = formatLocalDateTime(
        new Date(appointment.starts_at),
        timezone
      ).date;
      const list = map.get(date);
      if (list) list.push(appointment);
      else map.set(date, [appointment]);
    }
    return [...map.entries()];
  }, [appointments, timezone]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Agenda
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Upcoming appointments for the next 30 days.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Refresh
        </Button>
      </div>

      {error && (
        <Card>
          <CardContent className="flex items-center gap-2 py-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" />
            {error}
          </CardContent>
        </Card>
      )}

      {loading && appointments.length === 0 ? (
        <Card>
          <CardContent className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading appointments...
          </CardContent>
        </Card>
      ) : appointments.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <CalendarDays className="h-10 w-10 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">No appointments yet</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Appointments booked by the agent or by the reception team will appear here.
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
                  {dayLabel(date, today)}
                </h3>
                <Badge variant="secondary">{items.length}</Badge>
              </div>
              <Card>
                <CardContent className="divide-y divide-border p-0">
                  {items.map((appointment) => {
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
                            {contact?.name ?? contact?.phone ?? "Unknown contact"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {appointment.service}
                            {resource ? ` · ${resource.name}` : ""} · until {end.time}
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
                            ? "Rescheduled"
                            : "Scheduled"}
                        </Badge>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
