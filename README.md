<p align="center">
  <a href="https://lucasmendonca.ia.br/atendeflux/"><img src="./docs/imagens/capa.webp" alt="AtendeFlux: o WhatsApp da empresa, atendido em equipe"></a>
</p>

<h1 align="center">AtendeFlux</h1>

<p align="center">
  CRM de atendimento e vendas pelo WhatsApp, gratuito e de código aberto.<br>
  Instale no seu computador ou servidor, conecte o número por QR Code e atenda em equipe.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-3A6343" alt="Licença MIT"></a>
  <a href="./NOVIDADES.md"><img src="https://img.shields.io/badge/vers%C3%A3o-0.9.0-3A6343" alt="Versão 0.9.0"></a>
  <img src="https://img.shields.io/badge/Docker-pronto-3A6343?logo=docker&logoColor=white" alt="Roda com Docker">
  <img src="https://img.shields.io/badge/Next.js-16-3A6343?logo=nextdotjs" alt="Next.js 16">
  <img src="https://img.shields.io/badge/Supabase-Postgres-3A6343?logo=supabase&logoColor=white" alt="Supabase">
</p>

<p align="center">
  <a href="#-instalação"><b>Instalar</b></a> ·
  <a href="#-funções">Funções</a> ·
  <a href="https://lucasmendonca.ia.br/atendeflux/manual/">Manual</a> ·
  <a href="https://lucasmendonca.ia.br/atendeflux/novidades/">Novidades</a> ·
  <a href="https://wa.me/5531997980757?text=Ol%C3%A1%20Lucas!%20Vim%20pelo%20GitHub%20e%20quero%20ajuda%20para%20implantar%20o%20AtendeFlux."><b>Contratar a implantação</b></a>
</p>

---

## 📸 Telas

| Caixa de entrada | Funil em Kanban |
|:---:|:---:|
| [![Caixa de entrada com a conversa e os dados do cliente](./docs/imagens/inbox.webp)](./docs/imagens/inbox.webp) | [![Funil de vendas em Kanban](./docs/imagens/pipelines.webp)](./docs/imagens/pipelines.webp) |
| **Painel** | **Bot com IA** |
| [![Painel com indicadores do atendimento](./docs/imagens/painel.webp)](./docs/imagens/painel.webp) | [![Configuração do bot com IA](./docs/imagens/ia.webp)](./docs/imagens/ia.webp) |
| **Tempo de atendimento** | **Equipe e permissões** |
| [![Relatório de tempo de atendimento por vendedor](./docs/imagens/tempo.webp)](./docs/imagens/tempo.webp) | [![Membros da equipe e o que cada um vê](./docs/imagens/equipe.webp)](./docs/imagens/equipe.webp) |

<details>
<summary><b>Ver mais telas</b></summary>

| Origem dos leads | Horário de atendimento |
|:---:|:---:|
| [![Relatório de origem dos leads](./docs/imagens/origens.webp)](./docs/imagens/origens.webp) | [![Horário e meta de atendimento](./docs/imagens/horario.webp)](./docs/imagens/horario.webp) |
| **Sua marca** | |
| [![Nome, logo e dados da empresa](./docs/imagens/marca.webp)](./docs/imagens/marca.webp) | |

</details>

Os nomes, telefones e valores das telas são fictícios.

## ✨ Funções

### 💬 Atendimento

- Conexão por QR Code, e o número continua funcionando no celular
- Caixa de entrada única para a equipe, em tempo real
- Texto, imagem, vídeo, documento, gravação de áudio e reações
- Responsável, situação da conversa e contagem de não lidas
- Busca e filtros por responsável, etapa, tags e atraso
- Respostas rápidas
- O que você responde pelo celular também entra no histórico

### 🤖 Bot com IA

- Responde com as suas instruções e com a sua base de conhecimento
- Funciona com Google Gemini, OpenAI, Anthropic, NVIDIA, Ollama ou outro provedor compatível com OpenAI
- IA secundária assume se a principal falhar ou demorar
- Move o card no Kanban e marca tags durante a conversa
- Chama uma pessoa quando o cliente pede
- Pausa quando alguém da equipe responde e volta depois do tempo que você definir
- Sugere respostas para o vendedor revisar antes de enviar
- Área de testes e relatório de uso

### 📱 Comandos pelo seu celular

- O pedido de atendimento humano chega no seu WhatsApp
- Responda ao aviso e a mensagem vai para o cliente pelo número do CRM
- `#bot`, `#pausar`, `#status` e `#ajuda` controlam o bot à distância
- Lembretes até alguém atender

### 📊 Vendas

- Vários funis em Kanban, com valor e vendedor em cada card
- Envio para o funil sem sair da conversa
- Total, ticket médio, valor ponderado, ganhos e perdidos no mês
- Origem dos leads: links por canal e quanto cada canal vendeu

### 👥 Contatos

- Tags, campos personalizados e notas
- Lembretes com data e hora
- Importação por CSV
- Contato "Não comercial", fora do bot, do funil e dos relatórios

### ⏱️ Gestão da equipe

- Papéis de proprietário, administrador, agente e visualizador
- Você escolhe se o vendedor vê só os dele, também os sem responsável ou todos
- Tempo de atendimento por vendedor, contado só no horário da empresa
- Meta em minutos, com aviso de atraso para o vendedor e o gerente
- Relatórios em CSV e em PDF com a sua logo

### ⚡ Automações e integrações

- Automações por mensagem recebida, palavra-chave, contato novo ou tag
- Editor visual de fluxos (beta)
- [API pública](./docs/public-api.md) com chaves por permissão
- Webhooks assinados para outros sistemas
- [Servidor MCP](./docs/mcp.md) para usar o CRM em assistentes de IA

### 🎨 Personalização e segurança

- Nome e logo da sua empresa
- Tema claro e escuro, cinco paletas e tamanho de letra ajustável
- Interface em português, inglês, espanhol e coreano
- Chaves de IA criptografadas e regras de acesso aplicadas no banco

## 🚀 Instalação

Você precisa de:

- [Docker](https://docs.docker.com/get-started/get-docker/) (no Windows, o Docker Desktop) e Git;
- uma conta no [Supabase](https://supabase.com), que tem plano gratuito;
- o celular com o WhatsApp do número que vai atender;
- para o bot, a chave de um provedor de IA (opcional).

**1. Baixe o código**

```bash
git clone https://github.com/lucasmendonca-cmyk/atendeflux.git
cd atendeflux
```

Sem Git, baixe o [ZIP](https://lucasmendonca.ia.br/atendeflux/baixar).

**2. Crie e preencha o `.env.local`**

```bash
cp .env.crm.example .env.local
```

O [guia de instalação](./docs/instalacao-evolution.md#3-preencher-o-envlocal)
mostra onde pegar cada valor no Supabase e o comando que gera os segredos.

**3. Crie as tabelas e ligue o CRM**

```bash
docker compose -f docker-compose.crm.yml --env-file .env.local run --rm migrate
docker compose -f docker-compose.crm.yml --env-file .env.local up -d --build
```

**4. Entre em <http://localhost:3000>**, crie o seu usuário em `/signup` e
conecte o WhatsApp em **Configurações → WhatsApp**.

> **Antes de publicar na internet:** depois de criar o seu usuário, desligue o
> cadastro de novos usuários no Supabase (Authentication → Sign In / Providers).
> Nunca publique o `.env.local`.

Guias completos:

- [Instalação passo a passo, bot e acesso pela internet](./docs/instalacao-evolution.md)
- [Instalação em VPS](./docs/deploy-vps.md)

Para atualizar, rode `git pull` e repita os comandos do passo 3.

## 📌 Bom saber

- A conexão por QR Code não é oficial do WhatsApp. Disparo em massa ou mensagem
  para quem não conhece você pode bloquear o número.
- Cada instalação atende um número de WhatsApp.
- Disparos com modelos precisam da API oficial da Meta. Por QR Code eles não
  funcionam, e os botões viram um menu numerado em texto.
- Com uma automação ativa de "mensagem recebida" ou "palavra-chave", o bot com IA
  não responde. Use um ou outro.
- Os dados ficam no seu projeto do Supabase. As mensagens que o bot responde
  passam pelo provedor de IA que você escolher.

## 🤝 Quer que eu instale para você?

O programa é gratuito. A implantação é um serviço pago: instalação, conexão do
número, configuração do bot e do funil para a sua empresa.

<p>
  <a href="https://wa.me/5531997980757?text=Ol%C3%A1%20Lucas!%20Vim%20pelo%20GitHub%20e%20quero%20ajuda%20para%20implantar%20o%20AtendeFlux."><img src="https://img.shields.io/badge/Falar_no_WhatsApp-3A6343?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Falar com Lucas Mendonça no WhatsApp"></a>
  <a href="https://lucasmendonca.ia.br/"><img src="https://img.shields.io/badge/lucasmendonca.ia.br-24402c?style=for-the-badge" alt="Site de Lucas Mendonça"></a>
</p>

## Problemas e sugestões

Abra uma [issue](https://github.com/lucasmendonca-cmyk/atendeflux/issues), sem colar
chaves, senhas ou dados de clientes. Falhas de segurança seguem o
[SECURITY.md](./.github/SECURITY.md).

## Para desenvolvedores

Next.js 16, React 19, TypeScript, Tailwind v4 e Supabase. O WhatsApp conecta pela
[Evolution API](https://github.com/EvolutionAPI/evolution-api).

```bash
npm install
npm run dev
npm run lint && npm run typecheck && npm test
```

O nome técnico continua `wacrm` nos serviços do Docker, nas
chaves de API (`wacrm_live_`) e nos cabeçalhos de webhook (`X-Wacrm-*`), para não
quebrar instalações e integrações que já existem.

## Licença e créditos

[MIT](./LICENSE). O AtendeFlux é baseado no
[wacrm](https://github.com/ArnasDon/wacrm), de Arnas Donauskas, também MIT. Se
você redistribuir o código, mantenha o arquivo `LICENSE`.

WhatsApp é marca da Meta. Este projeto não tem vínculo com a Meta nem com o
WhatsApp.
