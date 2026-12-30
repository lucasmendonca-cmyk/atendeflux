'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Loader2, LogOut, QrCode, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';

interface Status {
  enabled: boolean;
  instance?: string;
  state?: 'open' | 'connecting' | 'close' | 'missing';
  phone?: string | null;
  qr?: string | null;
  pairingCode?: string | null;
  error?: string;
}

/** True when the build targets the Evolution API (QR code) instead of Meta. */
export const EVOLUTION_UI = process.env.NEXT_PUBLIC_WHATSAPP_PROVIDER === 'evolution';

/** WhatsApp connection by QR code (Evolution API). */
export function EvolutionConnect() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/evolution/setup');
      const data = (await res.json()) as Status;
      if (!res.ok) throw new Error(data.error || 'Falha ao consultar a Evolution');
      setStatus(data);
    } catch (err) {
      setStatus({ enabled: true, error: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // While waiting for the scan, poll so the QR refreshes and the page
  // flips to "connected" on its own.
  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    if (status?.state && status.state !== 'open' && status.qr) {
      timer.current = setInterval(() => void refresh(), 5000);
    }
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [status?.state, status?.qr, refresh]);

  const connect = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/evolution/setup', { method: 'POST' });
      const data = (await res.json()) as Status;
      if (!res.ok) throw new Error(data.error || 'Falha ao conectar');
      setStatus(data);
      if (data.state === 'open') toast.success('WhatsApp conectado');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao conectar');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    setBusy(true);
    try {
      await fetch('/api/evolution/setup', { method: 'DELETE' });
      toast.success('WhatsApp desconectado');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const connected = status?.state === 'open';

  return (
    <div>
      <SettingsPanelHead
        title="WhatsApp (QR Code)"
        description="Conexão pela Evolution API. O número continua funcionando no seu celular como aparelho vinculado."
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {connected ? <CheckCircle2 className="h-4 w-4 text-green-500" /> : <QrCode className="h-4 w-4" />}
            {connected ? 'Conectado' : 'Desconectado'}
          </CardTitle>
          <CardDescription>
            {status?.instance ? `Instância: ${status.instance}` : 'Evolution API'}
            {status?.phone ? ` · +${status.phone}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!status && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Consultando…
            </p>
          )}
          {status?.error && <p className="text-sm text-red-500">{status.error}</p>}

          {status && !connected && status.qr && (
            <div className="space-y-2">
              <p className="text-sm">
                No celular: WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b> e leia o QR:
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={status.qr} alt="QR Code do WhatsApp" className="h-64 w-64 rounded-md border bg-white p-2" />
              {status.pairingCode && (
                <p className="text-xs text-muted-foreground">Código de pareamento: {status.pairingCode}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!connected && (
              <Button onClick={connect} disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <QrCode className="mr-2 h-4 w-4" />}
                {status?.qr ? 'Gerar novo QR' : 'Conectar WhatsApp'}
              </Button>
            )}
            {connected && (
              <Button variant="outline" onClick={connect} disabled={busy}>
                <RefreshCw className="mr-2 h-4 w-4" /> Reaplicar webhook
              </Button>
            )}
            {connected && (
              <Button variant="outline" onClick={logout} disabled={busy}>
                <LogOut className="mr-2 h-4 w-4" /> Desconectar
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
