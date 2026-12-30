<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Versões

O número oficial é o `version` do `package.json` (e do `package-lock.json`). Aparece em Configurações.

- `fix` sobe o último número (1.2.1 → 1.2.2); `feat` sobe o do meio (1.2.2 → 1.3.0).
- A cada versão: subir o número (também no selo de versão do `README.md`), acrescentar a versão no topo do `NOVIDADES.md` (frases curtas para o cliente, sem termo técnico), rodar `python3 scripts/build_novidades.py`, publicar a página em `/atendeflux/novidades/` e trocar o ZIP de download, sempre com o nome `AtendeFlux.zip`.
