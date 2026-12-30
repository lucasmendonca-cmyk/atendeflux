# Subir o CRM numa VPS (Linux)

Mesma stack do PC (`docker-compose.crm.yml`): AtendeFlux (serviço `wacrm`) + Evolution + cron + Cloudflare Tunnel. O banco continua no **Supabase**, então não há dados do CRM para migrar. Só muda a máquina que roda os containers.

## Requisitos da VPS

- Ubuntu 22.04/24.04, **2 vCPU e 4 GB de RAM** no mínimo (o build do Next.js usa uns 2 GB; com 2 GB de RAM, crie 2 GB de swap).
- 20 GB de disco.
- Nenhuma porta aberta além do SSH: o acesso público vai pelo Cloudflare Tunnel.

## 1. Preparar a VPS

```bash
sudo apt update && sudo apt -y upgrade
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # saia e entre de novo no SSH
# Swap (se a VPS tiver 2 GB de RAM)
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
# Firewall: só SSH
sudo ufw allow OpenSSH && sudo ufw --force enable
```

## 2. Código

```bash
sudo apt install -y unzip
sudo mkdir -p /opt/wacrm && sudo chown $USER /opt/wacrm
curl -fL https://lucasmendonca.ia.br/atendeflux/baixar -o /tmp/atendeflux.zip
unzip -q /tmp/atendeflux.zip -d /tmp && cp -a /tmp/atendeflux/. /opt/wacrm/
cd /opt/wacrm
```

Se preferir o Git, no lugar das três últimas linhas: `git clone https://github.com/lucasmendonca-cmyk/atendeflux.git /opt/wacrm && cd /opt/wacrm`.

## 3. `.env.local`

Instalação nova, sem PC antes: rode `cp .env.crm.example .env.local`, preencha como no [guia de instalação](instalacao-evolution.md#3-preencher-o-envlocal), aplique as migrations (passo 4) e pule o item 1 do passo 5.

Vindo do PC: copie o `.env.local` do PC para `/opt/wacrm/.env.local` (por `scp`, nunca por chat ou e-mail). Ajustes na VPS:

| Variável | Valor na VPS |
|---|---|
| `ENCRYPTION_KEY` | **a mesma do PC**. As chaves de IA salvas no banco são criptografadas com ela; se mudar, a IA para. |
| `HOST_PORT` | `127.0.0.1:3000` (o CRM só fica acessível pelo túnel) |
| `NEXT_PUBLIC_SITE_URL` | `https://crm.seudominio.com.br` |
| `CLOUDFLARE_TUNNEL_TOKEN` | o mesmo token do túnel |

Proteja o arquivo: `chmod 600 .env.local`.

Logo do cliente por arquivo (opcional): copie a pasta `brand/`. Quem usa Configurações → Marca não precisa, porque fica no banco.

## 4. Migrations

Numa instalação nova, rode para criar as tabelas. Vindo do PC, o Supabase é o mesmo e as migrations já aplicadas continuam lá; só rode se vier migration nova:

```bash
docker compose -f docker-compose.crm.yml --env-file .env.local run --rm migrate
```

## 5. Trocar do PC para a VPS

O túnel e o WhatsApp só podem estar ativos em **um** lugar.

1. **No PC**, pare tudo: `docker compose -f docker-compose.crm.yml --env-file .env.local --profile tunnel down`
2. **Na VPS**, suba:
   ```bash
   docker compose -f docker-compose.crm.yml --env-file .env.local --profile tunnel up -d --build
   docker compose -f docker-compose.crm.yml ps    # wacrm "healthy"
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api/health   # 200
   ```
3. **WhatsApp:** na VPS a Evolution começa sem sessão. Abra o CRM → Configurações → WhatsApp → **Conectar WhatsApp** e leia o QR de novo. É o caminho mais simples. O histórico do CRM fica no Supabase e não se perde.
4. No celular, em Aparelhos conectados, remova o aparelho antigo ("CRM") do PC, se ainda aparecer.

## 6. IA secundária (Ollama)

O fallback `http://host.docker.internal:11434/v1` apontava para o Ollama do PC. Na VPS, escolha uma opção:

- Desligar a IA secundária em Agentes de IA → Configuração (o Gemini segue como principal).
- Usar outro provedor gratuito compatível com OpenAI (Groq, OpenRouter free).
- Instalar o Ollama na VPS (precisa de bem mais RAM; modelos de 4B pedem uns 4 GB a mais).

## 7. Atualizar depois

```bash
# baixe o ZIP novo e copie por cima, como no passo 2 (ou `git pull`, se usou o repositório)
cd /opt/wacrm
# se houver migration nova, aplique antes (passo 4)
docker compose -f docker-compose.crm.yml --env-file .env.local up -d --build wacrm
```

## 8. Backup

- **CRM:** no Supabase (o plano Free não tem backup diário automático; exporte de vez em quando com `pg_dump`, usando um cliente na mesma versão do Postgres do Supabase).
- **VPS:** guarde uma cópia do `.env.local` num cofre de senhas. Sem a `ENCRYPTION_KEY`, as chaves salvas no banco não podem ser lidas.

## Checklist pós-subida

- [ ] `https://crm.seudominio.com.br` abre e faz login
- [ ] WhatsApp conectado (QR lido na VPS)
- [ ] Mensagem de teste chega e o bot responde
- [ ] Alerta de humano chega no número principal
- [ ] Lembrete de card dispara (crie um para daqui a 2 min)
- [ ] Cadastro público desligado no Supabase e Site URL configurada
- [ ] Containers do PC parados
