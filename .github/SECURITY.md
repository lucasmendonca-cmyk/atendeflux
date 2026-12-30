# Segurança

**Não abra uma issue pública para falhas de segurança.**

Relate em particular por um destes caminhos:

- [Aviso de segurança no GitHub](https://github.com/lucasmendonca-cmyk/atendeflux/security/advisories/new) (preferido)
- [WhatsApp de Lucas Mendonça](https://wa.me/5531997980757)

Inclua o que acontece, os passos para repetir e a versão (aparece em
Configurações). Não envie chaves, senhas ou dados de clientes.

Falhas do Supabase, do Next.js, da Evolution API ou de outras dependências devem
ir para os responsáveis por elas. Se a falha também existir no projeto original,
avise [ArnasDon/wacrm](https://github.com/ArnasDon/wacrm/security/advisories/new).

## Para quem instala

- Desligue o cadastro público no Supabase depois de criar o seu usuário.
- Não exponha a Evolution API nem os bancos. Publique só o CRM.
- Guarde o `.env.local` fora do Git e em local seguro.
