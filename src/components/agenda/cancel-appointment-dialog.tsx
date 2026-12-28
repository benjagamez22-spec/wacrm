"use client";

import { useState } from "react";
import { AlertCircle, Loader2, XCircle } from "lucide-react";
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

interface CancelAppointment {
  id: string;
  resource_id: string;
  service: string;
  starts_at: string;
}

interface ResourceOption {
  id: string;
  name: string;
  timezone: string;
}

interface CancelAppointmentDialogProps {
  appointment: CancelAppointment;
  resource: ResourceOption | null;
  contactName: string | null;
  onClose: () => void;
  onDone: () => void;
}

export function CancelAppointmentDialog({
  appointment,
  resource,
  contactName,
  onClose,
  onDone,
}: CancelAppointmentDialogProps) {
  const t = useTranslations("Agenda.cancel");
  const timezone = resource?.timezone ?? DEFAULT_TIMEZONE;
  const current = formatLocalDateTime(new Date(appointment.starts_at), timezone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCancel() {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(
        `/api/agenda/appointments/${appointment.id}/cancel`,
        { method: "POST" },
      );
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

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="bg-popover text-popover-foreground sm:max-w-md">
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

        {error ? (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {error}
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            {t("keep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void handleCancel()}
            disabled={saving}
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t("cancelling")}
              </>
            ) : (
              <>
                <XCircle className="size-4" />
                {t("confirm")}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
