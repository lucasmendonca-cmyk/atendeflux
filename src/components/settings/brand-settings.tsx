'use client';

import { useEffect, useRef, useState } from 'react';
import { ImageUp, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { refreshBrand } from '@/hooks/use-brand';
import { COMPANY_FIELDS, COMPANY_FIELD_NAMES, type CompanyField } from '@/lib/brand/company';

const MAX_BYTES = 512 * 1024;
const PLACEHOLDERS: Record<CompanyField, string> = {
  company_document: '00.000.000/0001-00',
  company_phone: '(31) 99999-9999',
  company_address: 'Rua, número, bairro, cidade/UF',
};
const NO_COMPANY: Record<CompanyField, string> = {
  company_document: '',
  company_phone: '',
  company_address: '',
};
const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Settings → Marca: name + logo (sidebar, login, tab, reports) and the company
 * details printed in the report header. */
export function BrandSettings() {
  const { accountRole } = useAuth();
  const isAdmin = accountRole === 'owner' || accountRole === 'admin';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [company, setCompany] = useState(NO_COMPANY);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/brand/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setName(d.brand_name ?? '');
          setLogo(d.brand_logo ?? null);
          setCompany({
            company_document: d.company_document ?? '',
            company_phone: d.company_phone ?? '',
            company_address: d.company_address ?? '',
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) {
      toast.error('Use PNG, JPG, WEBP ou SVG.');
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error('Logo com no máximo 512 KB.');
      return;
    }
    setLogo(await readAsDataUrl(file));
  }

  async function save() {
    setSaving(true);
    try {
      const r = await fetch('/api/brand/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand_name: name, brand_logo: logo, ...company }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Falha ao salvar');
      await refreshBrand();
      toast.success('Marca salva');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao salvar');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Marca</CardTitle>
        <CardDescription>
          Nome e logo da empresa. Aparecem no menu lateral, na tela de login, na aba do navegador e no
          cabeçalho dos relatórios em PDF.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="brand-name">Nome</Label>
              <Input
                id="brand-name"
                value={name}
                maxLength={60}
                placeholder="Ex.: Ótica Central"
                onChange={(e) => setName(e.target.value)}
                disabled={!isAdmin}
              />
            </div>

            <div className="space-y-2">
              <Label>Logo</Label>
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
                  {logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logo} alt="Logo" className="h-full w-full object-contain" />
                  ) : (
                    <ImageUp className="h-6 w-6 text-muted-foreground" />
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={onPick} />
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={!isAdmin}>
                    <ImageUp className="mr-2 h-4 w-4" />
                    {logo ? 'Trocar logo' : 'Enviar logo'}
                  </Button>
                  {logo ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setLogo(null)} disabled={!isAdmin}>
                      <Trash2 className="mr-2 h-4 w-4" />
                      Remover
                    </Button>
                  ) : null}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">PNG, JPG, WEBP ou SVG, até 512 KB. Quadrado fica melhor.</p>
            </div>

            <div className="space-y-3 border-t border-border pt-5">
              <div>
                <p className="text-sm font-medium text-foreground">Dados para o cabeçalho do relatório</p>
                <p className="text-xs text-muted-foreground">Opcionais. O que ficar em branco não aparece.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {COMPANY_FIELD_NAMES.map((field) => (
                  <div key={field} className={field === 'company_address' ? 'space-y-2 sm:col-span-2' : 'space-y-2'}>
                    <Label htmlFor={field}>{COMPANY_FIELDS[field].label}</Label>
                    <Input
                      id={field}
                      value={company[field]}
                      maxLength={COMPANY_FIELDS[field].max}
                      placeholder={PLACEHOLDERS[field]}
                      onChange={(e) => setCompany((prev) => ({ ...prev, [field]: e.target.value }))}
                      disabled={!isAdmin}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <Button onClick={save} disabled={!isAdmin || saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Salvar
              </Button>
            </div>
            {!isAdmin ? (
              <p className="text-xs text-muted-foreground">Só administradores podem alterar a marca.</p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
