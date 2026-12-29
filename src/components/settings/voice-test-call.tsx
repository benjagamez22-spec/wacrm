"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, PhoneCall, PhoneOff } from "lucide-react";
import { useTranslations } from "next-intl";

import type { RetellWebClient } from "retell-client-js-sdk";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface VoiceTestCallProps {
  agentName?: string | null;
  clinicName?: string | null;
  disabled?: boolean;
}

type CallPhase = "idle" | "connecting" | "live" | "ended" | "error";

interface WebCallSession {
  callId: string;
  accessToken: string;
  transport?: "gateway" | "livekit";
  iceServers?: RTCIceServer[];
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function VoiceTestCall({
  agentName,
  clinicName,
  disabled = false,
}: VoiceTestCallProps) {
  const t = useTranslations("Settings.voiceAgent");
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const clientRef = useRef<RetellWebClient | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const client = clientRef.current;
      clientRef.current = null;
      if (client) {
        client.removeAllListeners();
        client.stopCall();
      }
    };
  }, []);

  useEffect(() => {
    if (phase !== "live") return;
    const timer = window.setInterval(() => {
      setSeconds((value) => value + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const stopClient = useCallback(() => {
    const client = clientRef.current;
    clientRef.current = null;
    if (!client) return;
    client.removeAllListeners();
    client.stopCall();
  }, []);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      stopClient();
      setOpen(false);
      return;
    }
    setPhase("idle");
    setError(null);
    setSeconds(0);
    setOpen(true);
  }

  async function startCall() {
    setError(null);
    setSeconds(0);
    setPhase("connecting");
    try {
      const res = await fetch("/api/voice/agent/web-call", {
        method: "POST",
      });
      const payload = (await res.json().catch(() => null)) as
        | { data?: WebCallSession; error?: string }
        | null;
      if (!res.ok || !payload?.data) {
        throw new Error(payload?.error ?? t("testCallError"));
      }

      const { RetellWebClient } = await import("retell-client-js-sdk");
      const client = new RetellWebClient();
      clientRef.current = client;

      client.on("call_started", () => {
        if (mountedRef.current && clientRef.current === client) {
          setPhase("live");
        }
      });
      client.on("call_ended", () => {
        if (mountedRef.current && clientRef.current === client) {
          clientRef.current = null;
          setPhase("ended");
        }
      });
      client.on("error", () => {
        if (mountedRef.current && clientRef.current === client) {
          clientRef.current = null;
          client.removeAllListeners();
          client.stopCall();
          setError(t("testCallError"));
          setPhase("error");
        }
      });

      await client.startCall({
        callId: payload.data.callId,
        accessToken: payload.data.accessToken,
        transport: payload.data.transport ?? "gateway",
        iceServers: payload.data.iceServers ?? [],
      });
      if (mountedRef.current && clientRef.current === client) {
        setPhase((current) => (current === "connecting" ? "live" : current));
      }
    } catch (err) {
      stopClient();
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : t("testCallError"));
        setPhase("error");
      }
    }
  }

  function endCall() {
    stopClient();
    setPhase("ended");
  }

  function closeDialog() {
    stopClient();
    setOpen(false);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => handleOpenChange(true)}
        disabled={disabled}
        title={disabled ? t("testCallDisabled") : undefined}
      >
        <PhoneCall className="size-4" />
        {t("testCall")}
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="bg-popover text-popover-foreground sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {t("testCallTitle")}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t("testCallDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <p className="font-medium text-foreground">
              {t("testCallContext", {
                agent: agentName || t("title"),
                clinic: clinicName || t("noClinic"),
              })}
            </p>

            {phase === "idle" ? (
              <p className="text-xs text-muted-foreground">
                {t("testCallMicrophone")}
              </p>
            ) : null}

            {phase === "connecting" ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status" aria-live="polite">
                <Loader2 className="size-4 animate-spin" />
                {t("testCallConnecting")}
              </p>
            ) : null}

            {phase === "live" ? (
              <p className="flex items-center gap-2 text-xs text-foreground" role="status" aria-live="polite">
                <span className="size-2 rounded-full bg-emerald-500" />
                {t("testCallLive")}
                <span className="font-mono text-muted-foreground">
                  {formatDuration(seconds)}
                </span>
              </p>
            ) : null}

            {phase === "ended" ? (
              <div className="space-y-1 text-xs" role="status" aria-live="polite">
                <p className="font-medium text-foreground">
                  {t("testCallEnded")}
                </p>
                <p className="text-muted-foreground">
                  {t("testCallEndedHint")}
                </p>
              </div>
            ) : null}

            {phase === "error" && error ? (
              <p className="text-xs text-red-400" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            {phase === "idle" ? (
              <>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  {t("testCallClose")}
                </Button>
                <Button
                  type="button"
                  onClick={() => void startCall()}
                  disabled={disabled}
                >
                  <PhoneCall className="size-4" />
                  {t("testCallStart")}
                </Button>
              </>
            ) : null}

            {phase === "connecting" ? (
              <Button type="button" variant="outline" onClick={closeDialog}>
                {t("testCallClose")}
              </Button>
            ) : null}

            {phase === "live" ? (
              <Button type="button" variant="destructive" onClick={endCall}>
                <PhoneOff className="size-4" />
                {t("testCallEnd")}
              </Button>
            ) : null}

            {phase === "ended" ? (
              <Button type="button" onClick={closeDialog}>
                {t("testCallClose")}
              </Button>
            ) : null}

            {phase === "error" ? (
              <>
                <Button type="button" variant="outline" onClick={closeDialog}>
                  {t("testCallClose")}
                </Button>
                <Button
                  type="button"
                  onClick={() => void startCall()}
                  disabled={disabled}
                >
                  {t("testCallRetry")}
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
