"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, CalendarPlus, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { createClient } from "@/lib/supabase/client";
import { addDays, formatLocalDateTime } from "@/lib/agenda/schedule";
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
import { Textarea } from "@/components/ui/textarea";

interface ResourceOption {
  id: string;
  name: string;
  timezone: string;
}

interface ServiceOption {
  id: string;
  name: string;
  duration_min: number;
}

interface ContactOption {
  id: string;
  name: string | null;
  phone: string | null;
}

interface SlotOption {
  startsAt: string;
  localTime: string;
}

interface CreateAppointmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

const selectClass =
  "h-9 w-full rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60";

export function CreateAppointmentDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateAppointmentDialogProps) {
  const t = useTranslations("Agenda.create");
  const supabase = useMemo(() => createClient(), []);

  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [contactId, setContactId] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState(false);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    setLoading(true);
    setLoadError(false);
    setFormError(null);
    setSaving(false);
    setContactId("");
    setResourceId("");
    setServiceId("");
    setDate("");
    setStartsAt("");
    setSlots([]);
    setSlotsLoading(false);
    setSlotsError(false);
    setNotes("");

    (async () => {
      const [resourcesRes, servicesRes, contactsRes] = await Promise.all([
        supabase
          .from("agenda_resources")
          .select("id, name, timezone")
          .eq("is_active", true)
          .order("name"),
        supabase
          .from("agenda_services")
          .select("id, name, duration_min")
          .eq("is_active", true)
          .order("name"),
        supabase
          .from("contacts")
          .select("id, name, phone")
          .order("name")
          .limit(500),
      ]);
      if (cancelled) return;

      if (resourcesRes.error || servicesRes.error || contactsRes.error) {
        setLoadError(true);
        setLoading(false);
        return;
      }

      const nextResources = (resourcesRes.data ?? []) as ResourceOption[];
      const nextServices = (servicesRes.data ?? []) as ServiceOption[];
      setResources(nextResources);
      setServices(nextServices);
      setContacts((contactsRes.data ?? []) as ContactOption[]);

      const firstResource = nextResources[0];
      if (firstResource) {
        const today = formatLocalDateTime(new Date(), firstResource.timezone).date;
        setResourceId(firstResource.id);
        setDate(addDays(today, 1));
      }
      if (nextServices[0]) setServiceId(nextServices[0].id);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, supabase]);

  const selectedResource = resources.find((r) => r.id === resourceId) ?? null;
  const selectedService = services.find((s) => s.id === serviceId) ?? null;
  const todayForResource = selectedResource
    ? formatLocalDateTime(new Date(), selectedResource.timezone).date
    : undefined;

  useEffect(() => {
    if (!open) return;
    if (!resourceId || !serviceId || !date) {
      setSlots([]);
      setStartsAt("");
      setSlotsLoading(false);
      setSlotsError(false);
      return;
    }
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
          body: JSON.stringify({ resourceId, serviceId, date }),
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
  }, [open, resourceId, serviceId, date]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!contactId) {
      setFormError(t("contactRequired"));
      return;
    }
    if (!selectedResource || !selectedService || !date || !startsAt) {
      setFormError(t("invalidDate"));
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/agenda/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId,
          resourceId,
          serviceId,
          startsAt,
          notes: notes.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { error?: unknown }
        | null;
      if (!res.ok) {
        setFormError(
          res.status === 401 || res.status === 403
            ? t("createError")
            : typeof payload?.error === "string"
              ? payload.error
              : t("createError"),
        );
        setSaving(false);
        return;
      }

      toast.success(t("created"));
      onCreated();
      onOpenChange(false);
    } catch {
      setFormError(t("createError"));
    } finally {
      setSaving(false);
    }
  }

  const noContactOptions = !loading && contacts.length === 0;
  const noResourceOptions = !loading && resources.length === 0;
  const noServiceOptions = !loading && services.length === 0;
  const canSubmit =
    !loading &&
    !loadError &&
    !saving &&
    !!contactId &&
    !!selectedResource &&
    !!selectedService &&
    !!date &&
    !!startsAt;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover text-popover-foreground sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">
            {t("title")}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {t("description")}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("loading")}
          </div>
        ) : loadError ? (
          <div className="flex items-start gap-2 py-6 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {t("loadError")}
          </div>
        ) : noContactOptions || noResourceOptions || noServiceOptions ? (
          <div className="space-y-2 py-4 text-sm text-muted-foreground">
            {noContactOptions ? <p>{t("noContacts")}</p> : null}
            {noResourceOptions ? <p>{t("noResources")}</p> : null}
            {noServiceOptions ? <p>{t("noServices")}</p> : null}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError ? (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-400">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {formError}
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="appointment-contact" className="text-foreground">
                {t("contactLabel")}
              </Label>
              <select
                id="appointment-contact"
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                disabled={saving}
                className={selectClass}
              >
                <option value="">{t("contactPlaceholder")}</option>
                {contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.name || contact.phone || t("unknownContact")}
                    {contact.name && contact.phone ? ` · ${contact.phone}` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="appointment-resource" className="text-foreground">
                  {t("resourceLabel")}
                </Label>
                <select
                  id="appointment-resource"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                  disabled={saving}
                  className={selectClass}
                >
                  <option value="">{t("resourcePlaceholder")}</option>
                  {resources.map((resource) => (
                    <option key={resource.id} value={resource.id}>
                      {resource.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="appointment-service" className="text-foreground">
                  {t("serviceLabel")}
                </Label>
                <select
                  id="appointment-service"
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  disabled={saving}
                  className={selectClass}
                >
                  <option value="">{t("servicePlaceholder")}</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name} · {service.duration_min} min
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="appointment-date" className="text-foreground">
                  {t("dateLabel")}
                </Label>
                <Input
                  id="appointment-date"
                  type="date"
                  value={date}
                  min={todayForResource}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={saving}
                  className="bg-muted text-foreground"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="appointment-time" className="text-foreground">
                  {t("timeLabel")}
                </Label>
                {slotsLoading ? (
                  <div className="flex h-9 items-center gap-2 rounded-lg border border-border bg-muted px-2.5 text-sm text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                    {t("availabilityLoading")}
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
                    id="appointment-time"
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

            {selectedResource ? (
              <p className="text-xs text-muted-foreground">
                {selectedService
                  ? `${t("duration", { minutes: selectedService.duration_min })} · `
                  : ""}
                {t("timezoneHint", { timezone: selectedResource.timezone })}
              </p>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="appointment-notes" className="text-foreground">
                {t("notesLabel")}
              </Label>
              <Textarea
                id="appointment-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("notesPlaceholder")}
                disabled={saving}
                className="min-h-16 bg-muted text-foreground"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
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
                    <CalendarPlus className="size-4" />
                    {t("create")}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
