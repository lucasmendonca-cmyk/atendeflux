# Instalação no Docker (WhatsApp por QR Code + bot)

Stack: **AtendeFlux** (Next.js, serviço `wacrm` no Docker) + **Evolution API** (WhatsApp via QR) + **cron** + **Cloudflare Tunnel**, tudo no Docker do seu PC. O banco do CRM é o **Supabase** (nuvem, plano Free).

```
Celular (WhatsApp) ⇄ Evolution API ⇄ AtendeFlux ⇄ Supabase
                                   ⇅
                    Gemini (principal) / Ollama local (secundária)
Internet → Cloudflare Tunnel → AtendeFlux   (Evolution e bancos ficam fora do túnel)
```

## 1. Pré-requisitos

- Docker Desktop rodando
- Projeto no Supabase (região São Paulo)
- Domínio na Cloudflare (ex.: `crm.seudominio.com.br`)
- Ollama no Windows (opcional, IA secundária) — `ollama list` deve listar o modelo

## 2. Baixar o código

No PowerShell, com o [Git](https://git-scm.com/downloads) instalado:

```powershell
mkdir C:\docker -Force
cd C:\docker
git clone https://github.com/lucasmendonca-cmyk/atendeflux.git
cd atendeflux
copy .env.crm.example .env.local
```

Sem Git, baixe o ZIP em <https://lucasmendonca.ia.br/atendeflux/>, extraia em `C:\docker` e rode só as duas últimas linhas, dentro de `C:\docker\atendeflux`.

## 3. Preencher o `.env.local`

**Segredos aleatórios** — rode e cole o resultado no `.env.local` (a saída aparece só no seu terminal):

```powershell
docker run --rm node:22-alpine node -e "const c=require('crypto');for (const k of ['ENCRYPTION_KEY','META_APP_SECRET','AUTOMATION_CRON_SECRET','EVOLUTION_API_KEY','EVOLUTION_WEBHOOK_TOKEN','EVOLUTION_DB_PASSWORD']) console.log(k+'='+c.randomBytes(32).toString('hex'))"
```

**Supabase** (Project Settings → API / Database):

| Variável | Onde pegar |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | API → `anon` / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | API → `service_role` / secret key |
| `SUPABASE_DB_URL` | Connect → Session pooler → URI (troque `[YOUR-PASSWORD]` pela senha do banco) |

## 4. Aplicar as migrations (cria as tabelas)

```powershell
docker compose -f docker-compose.crm.yml --env-file .env.local run --rm migrate
```

Termina com `Migrations aplicadas.` Rode de novo sempre que vier migration nova.

## 5. Subir o CRM

```powershell
docker compose -f docker-compose.crm.yml --env-file .env.local up -d --build
```

Abra <http://localhost:3000>, crie seu usuário em **/signup** e confirme o e-mail.

**Depois de criar seu usuário**, no Supabase: Authentication → Sign In / Providers → desligue **Allow new users to sign up**. Em Authentication → URL Configuration, coloque `https://crm.seudominio.com.br` como Site URL.

## 6. Conectar o WhatsApp

1. CRM → **Configurações → WhatsApp** → **Conectar WhatsApp**
2. No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho → leia o QR
3. A tela muda para **Conectado**

O número continua funcionando no celular. Mensagens que você manda pelo celular aparecem no CRM e pausam o bot naquela conversa.

## 7. Configurar a IA

CRM → **Agentes → Configuração**

- **IA principal (Gemini grátis)**: Provedor *OpenAI-compatível*, Base URL `https://generativelanguage.googleapis.com/v1beta/openai`, um modelo Flash (use o id que aparece no AI Studio), chave do Google AI Studio. Cole o seu prompt em *Instruções*. Ligue *Ativo* e *Resposta automática*. *Máx. respostas* = `0` para ilimitado.
- **Bot do WhatsApp** (card abaixo):
  - IA secundária: URL `http://host.docker.internal:11434/v1`, modelo `nemotron-3-nano:4b`, chave vazia
  - Seu número principal (ex.: `5531999999999`), minutos de inatividade, lembretes (10 min × 5)
  - Kanban: escolha o pipeline e as etapas permitidas

No prompt, explique quando mover o card. Exemplo:

```
Quando o cliente pedir orçamento, mova para "Proposta".
Quando confirmar o pagamento, mova para "Fechado" e marque a tag "cliente".
Se pedir para falar com uma pessoa, chame um humano.
```

O bot usa as linhas `[[ETAPA: ...]]` e `[[TAG: ...]]` internamente — o cliente nunca vê.

## 8. Comandos pelo seu número principal

Quando alguém pede humano, chega no seu WhatsApp:

```
🙋 Fulano quer falar com um humano
wa.me/5531988887777
“última mensagem do cliente”
```

Responda **citando o alerta**:

| Você manda | Efeito |
|---|---|
| texto normal | vai para o cliente pelo número do CRM |
| `#bot` | devolve ao bot (ele avisa que todos estão ocupados); lembretes continuam até alguém responder |
| `#pausar` | bot fica quieto nessa conversa até `#bot` |
| `#status` | lista quem está aguardando |
| `#ajuda` | lista os comandos |

## 9. Publicar com Cloudflare Tunnel

1. Cloudflare → Zero Trust → Networks → Tunnels → **Create a tunnel** → Cloudflared → nome `wacrm`
2. Copie o **token** para `CLOUDFLARE_TUNNEL_TOKEN` no `.env.local`
3. Public hostname: `crm.seudominio.com.br` → Service `HTTP` → `wacrm:3000`
4. Suba com o túnel:

```powershell
docker compose -f docker-compose.crm.yml --env-file .env.local --profile tunnel up -d
```

## Manutenção

```powershell
# logs
docker compose -f docker-compose.crm.yml logs -f wacrm evolution
# atualizar depois de um git pull (ou de extrair um ZIP novo por cima)
docker compose -f docker-compose.crm.yml --env-file .env.local run --rm migrate
docker compose -f docker-compose.crm.yml --env-file .env.local --profile tunnel up -d --build
```

## Limites conhecidos

- Conexão por QR não é oficial: disparo em massa pode bloquear o número.
- O celular precisa abrir o WhatsApp pelo menos a cada ~14 dias.
- Templates da Meta e botões interativos não existem por QR: botões viram menu numerado em texto.
- Respostas enviadas por relay (`texto citando o alerta`) aparecem no CRM como mensagem do bot.

## Próximo passo: VPS

Para tirar do PC e rodar numa VPS, veja [deploy-vps.md](deploy-vps.md).
