"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CalendarClock, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  DEFAULT_TIMEZONE,
  formatLocalDateTime,
} from "@/lib/agenda/schedule";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface RescheduleAppointment {
  id: string;
  resource_id: string;
  service: string;
  starts_at: string;
  ends_at: string;
}

interface ResourceOption {
  id: string;
  name: string;
  timezone: string;
}

interface SlotOption {
  startsAt: string;
  localTime: string;
}

interface RescheduleAppointmentDialogProps {
  appointment: RescheduleAppointment;
  resource: ResourceOption | null;
  contactName: string | null;
  onClose: () => void;
  onDone: () => void;
}

const selectClass =
  "h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60";

export function RescheduleAppointmentDialog({
  appointment,
  resource,
  contactName,
  onClose,
  onDone,
}: RescheduleAppointmentDialogProps) {
  const t = useTranslations("Agenda.reschedule");
  const timezone = resource?.timezone ?? DEFAULT_TIMEZONE;
  const current = formatLocalDateTime(new Date(appointment.starts_at), timezone);
  const today = formatLocalDateTime(new Date(), timezone).date;

  const [date, setDate] = useState(current.date);
  const [startsAt, setStartsAt] = useState("");
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [slotsError, setSlotsError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    setSlots([]);
    setStartsAt("");
    setSlotsLoading(true);
    setSlotsError(false);

    (async () => {
      try {
        const res = await fetch("/api/agenda/availability", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appointmentId: appointment.id, date }),
        });
        const payload = (await res.json().catch(() => null)) as
          | { availability?: { slots?: SlotOption[] }; error?: unknown }
          | null;
        if (cancelled) return;
        if (!res.ok) {
          setSlotsError(true);
          return;
        }
        setSlots(payload?.availability?.slots ?? []);
      } catch {
        if (!cancelled) setSlotsError(true);
      } finally {
        if (!cancelled) setSlotsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [appointment.id, date]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date || !startsAt) {
      setError(t("invalidSlot"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/agenda/appointments/${appointment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startsAt }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { error?: unknown }
        | null;
      if (!res.ok) {
        setError(
          res.status === 401 || res.status === 403
            ? t("saveError")
            : typeof payload?.error === "string"
              ? payload.error
              : t("saveError"),
        );
        return;
      }
      toast.success(t("saved"));
      onDone();
      onClose();
    } catch {
      setError(t("saveError"));
    } finally {
      setSaving(false);
    }
  }

  const canSubmit = !saving && !slotsLoading && !slotsError && !!startsAt;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="bg-popover text-popover-foreground sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {t("description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
          <p className="font-medium text-foreground">
            {contactName ?? appointment.service}
          </p>
          <p className="text-xs text-muted-foreground">
            {appointment.service}
            {resource ? ` · ${resource.name}` : ""} · {current.date}{" "}
            {current.time}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-400">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {error}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="reschedule-date" className="text-foreground">
                {t("dateLabel")}
              </Label>
              <Input
                id="reschedule-date"
                type="date"
                value={date}
                min={today}
                onChange={(e) => setDate(e.target.value)}
                disabled={saving}
                className="bg-muted text-foreground"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="reschedule-time" className="text-foreground">
                {t("timeLabel")}
              </Label>
              {slotsLoading ? (
                <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted px-2.5 text-sm text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  {t("loadingSlots")}
                </div>
              ) : slotsError ? (
                <p className="flex h-9 items-center gap-1.5 text-sm text-destructive">
                  <AlertCircle className="size-4 shrink-0" />
                  {t("availabilityError")}
                </p>
              ) : slots.length === 0 ? (
                <p className="flex h-9 items-center text-sm text-muted-foreground">
                  {t("noSlots")}
                </p>
              ) : (
                <select
                  id="reschedule-time"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  disabled={saving}
                  className={selectClass}
                >
                  <option value="">{t("slotPlaceholder")}</option>
                  {slots.map((slot) => (
                    <option key={slot.startsAt} value={slot.startsAt}>
                      {slot.localTime}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">{t("keepNote")}</p>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t("saving")}
                </>
              ) : (
                <>
                  <CalendarClock className="size-4" />
                  {t("save")}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
