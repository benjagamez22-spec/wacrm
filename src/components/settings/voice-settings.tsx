'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Phone } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/hooks/use-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

import { SettingsPanelHead } from './settings-panel-head';

interface VoiceAgentStatus {
  connected: boolean;
  provider?: string;
  agent_id?: string;
  llm_id?: string;
  agent_name?: string | null;
  clinic_name?: string | null;
  language?: string | null;
  voice_id?: string | null;
  phone_number?: string | null;
  transfer_number?: string | null;
  greeting?: string | null;
  is_active?: boolean;
  provisioned_at?: string | null;
}

interface VoiceFormState {
  agentName: string;
  clinicName: string;
  voiceId: string;
  language: string;
  greeting: string;
  transferNumber: string;
  apiKey: string;
}

const EMPTY_FORM: VoiceFormState = {
  agentName: 'Sofía',
  clinicName: '',
  voiceId: 'retell-Andrea',
  language: 'es-419',
  greeting: '',
  transferNumber: '',
  apiKey: '',
};

export function VoiceSettings() {
  const { canEditSettings, profileLoading } = useAuth();
  const t = useTranslations('Settings.voiceAgent');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<VoiceAgentStatus | null>(null);
  const [form, setForm] = useState<VoiceFormState>(EMPTY_FORM);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/voice/retell', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as {
        data?: VoiceAgentStatus;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? t('loadError'));
      const data = json.data ?? { connected: false };
      setStatus(data);
      setForm({
        ...EMPTY_FORM,
        agentName: data.agent_name ?? EMPTY_FORM.agentName,
        clinicName: data.clinic_name ?? EMPTY_FORM.clinicName,
        voiceId: data.voice_id ?? EMPTY_FORM.voiceId,
        language: data.language ?? EMPTY_FORM.language,
        greeting: data.greeting ?? '',
        transferNumber: data.transfer_number ?? '',
        apiKey: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (profileLoading) return;
    if (!canEditSettings) {
      setLoading(false);
      return;
    }
    void load();
  }, [profileLoading, canEditSettings, load]);

  function setField<K extends keyof VoiceFormState>(key: K, value: VoiceFormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function useDefaultGreeting() {
    const agent = form.agentName.trim() || 'Sofía';
    const clinic = form.clinicName.trim() || t('defaultClinic');
    setField('greeting', t('defaultGreeting', { agent, clinic }));
  }

  async function save() {
    setError(null);
    if (!form.agentName.trim() || !form.clinicName.trim()) {
      setError(t('validation.agentClinicRequired'));
      return;
    }
    if (!form.voiceId.trim() || !form.language.trim()) {
      setError(t('validation.voiceLanguageRequired'));
      return;
    }
    if (!status?.connected && !form.apiKey.trim()) {
      setError(t('validation.apiKeyRequired'));
      return;
    }
    if (form.greeting.trim() && !/grab|record/i.test(form.greeting)) {
      setError(t('validation.greetingRecording'));
      return;
    }

    const body: Record<string, string> = {
      agent_name: form.agentName.trim(),
      clinic_name: form.clinicName.trim(),
      voice_id: form.voiceId.trim(),
      language: form.language.trim(),
      greeting: form.greeting.trim(),
      transfer_number: form.transferNumber.trim(),
    };
    if (form.apiKey.trim()) body.api_key = form.apiKey.trim();

    setSaving(true);
    try {
      const res = await fetch('/api/voice/retell/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: { version?: number; published?: boolean };
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? t('saveError'));
      const version = json.data?.version;
      toast.success(
        status?.connected
          ? typeof version === 'number'
            ? t('updatedVersionToast', { version })
            : t('updatedToast')
          : t('connectedToast')
      );
      setField('apiKey', '');
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : t('saveError');
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (profileLoading) {
    return (
      <section className="max-w-2xl space-y-4">
        <SettingsPanelHead
          title={t('title')}
          description={t('descriptionAccount')}
        />
        <Card>
          <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('loadingAccount')}
          </CardContent>
        </Card>
      </section>
    );
  }

  if (!canEditSettings) {
    return (
      <section className="max-w-2xl space-y-4">
        <SettingsPanelHead
          title={t('title')}
          description={t('descriptionAccount')}
        />
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            {t('adminOnly')}
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="max-w-2xl space-y-5 animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('descriptionCalls')}
      />

      {loading ? (
        <Card>
          <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('loadingVoice')}
          </CardContent>
        </Card>
      ) : (
        <>
          {status?.connected ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Phone className="size-4 text-primary-text" />
                  {t('retellAgent')}
                  <Badge variant={status.is_active ? 'secondary' : 'outline'}>
                    {status.is_active ? t('active') : t('inactive')}
                  </Badge>
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {status.agent_name || t('title')} · {status.clinic_name || t('noClinic')}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                <div>
                  <span className="font-medium text-foreground">{t('agentId')}</span>{' '}
                  <span className="font-mono">{status.agent_id || '—'}</span>
                </div>
                <div>
                  <span className="font-medium text-foreground">{t('llmId')}</span>{' '}
                  <span className="font-mono">{status.llm_id || '—'}</span>
                </div>
                <div>
                  <span className="font-medium text-foreground">{t('phoneNumber')}</span>{' '}
                  {status.phone_number || t('phoneNotAssigned')}
                </div>
                <div>
                  <span className="font-medium text-foreground">{t('provider')}</span>{' '}
                  {status.provider || 'retell'}
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-foreground">
                  <Phone className="size-4 text-primary-text" />
                  {t('connectTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('connectHint')}
                </CardDescription>
              </CardHeader>
            </Card>
          )}

          {error && (
            <Card>
              <CardContent className="py-3 text-sm text-destructive">{error}</CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">
                {status?.connected ? t('settingsTitle') : t('newTitle')}
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('settingsHint')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="voice-agent-name">{t('agentNameLabel')}</Label>
                  <Input
                    id="voice-agent-name"
                    value={form.agentName}
                    onChange={(e) => setField('agentName', e.target.value)}
                    placeholder="Sofía"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="voice-clinic-name">{t('clinicNameLabel')}</Label>
                  <Input
                    id="voice-clinic-name"
                    value={form.clinicName}
                    onChange={(e) => setField('clinicName', e.target.value)}
                    placeholder="Consultorio Pediátrico Demo"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="voice-id">{t('voiceIdLabel')}</Label>
                  <Input
                    id="voice-id"
                    value={form.voiceId}
                    onChange={(e) => setField('voiceId', e.target.value)}
                    placeholder="retell-Andrea"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('voiceIdHint')}
                  </p>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="voice-language">{t('languageLabel')}</Label>
                  <Input
                    id="voice-language"
                    value={form.language}
                    onChange={(e) => setField('language', e.target.value)}
                    placeholder="es-419"
                  />
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="voice-transfer-number">
                    {t('transferLabel')}
                  </Label>
                  <Input
                    id="voice-transfer-number"
                    value={form.transferNumber}
                    onChange={(e) => setField('transferNumber', e.target.value)}
                    placeholder="+529991234567"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('transferHint')}
                  </p>
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="voice-api-key">
                    {status?.connected ? t('apiKeyLabelOptional') : t('apiKeyLabelRequired')}
                  </Label>
                  <Input
                    id="voice-api-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={form.apiKey}
                    onChange={(e) => setField('apiKey', e.target.value)}
                    placeholder="key_..."
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('apiKeyHint')}
                  </p>
                </div>
                <div className="grid gap-2 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor="voice-greeting">{t('greetingLabel')}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={useDefaultGreeting}
                    >
                      {t('useDefaultGreeting')}
                    </Button>
                  </div>
                  <Textarea
                    id="voice-greeting"
                    value={form.greeting}
                    onChange={(e) => setField('greeting', e.target.value)}
                    placeholder={t('greetingPlaceholder')}
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('greetingHint')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => void save()} disabled={saving}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {status?.connected ? t('savePublish') : t('connectPublish')}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {t('timezoneHint')}
                </p>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
