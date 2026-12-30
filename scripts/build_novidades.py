#!/usr/bin/env python3
"""Gera a página /atendeflux/novidades/ a partir do NOVIDADES.md.

Uso: python3 scripts/build_novidades.py [saida.html]   (padrão: dist/novidades/index.html)
Para se a versão do topo do NOVIDADES.md for diferente da do package.json.
"""
import html
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
B = "https://lucasmendonca.ia.br/atendeflux/"
ICO = '<i><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></i>'


def ler(texto):
    versoes = []
    for n, linha in enumerate(texto.splitlines(), 1):
        linha = linha.strip()
        if not linha or (linha.startswith("# ") and not versoes):
            continue
        if m := re.fullmatch(r"## (\d+\.\d+\.\d+) — (\d{2}/\d{2}/\d{4})", linha):
            versoes.append((m[1], m[2], []))
        elif versoes and (m := re.fullmatch(r"\*\*(Novidades|Correções)\*\*", linha)):
            versoes[-1][2].append((m[1], []))
        elif versoes and versoes[-1][2] and linha.startswith("- "):
            versoes[-1][2][-1][1].append(linha[2:])
        else:
            sys.exit(f"NOVIDADES.md, linha {n}: formato inesperado: {linha}")
    return versoes


def cartao(versao, data, listas):
    corpo = "".join(
        f"<h3>{t}</h3><ul>" + "".join(f"<li>{html.escape(i, quote=False)}</li>" for i in itens) + "</ul>"
        for t, itens in listas if itens
    )
    return f'<section class="rel" id="v{versao}"><h2>{versao} — {data}</h2>{corpo}</section>'


def pagina(versoes):
    cartoes = "\n".join(cartao(*v) for v in versoes)
    return f'''<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Novidades do AtendeFlux</title>
<meta name="description" content="O que mudou em cada versão do AtendeFlux: novidades e correções.">
<meta property="og:title" content="Novidades do AtendeFlux">
<meta property="og:description" content="O que mudou em cada versão do AtendeFlux: novidades e correções.">
<meta property="og:type" content="website">
<meta property="og:image" content="{B}img/og.jpg">
<link rel="canonical" href="{B}novidades/">
<link rel="icon" href="{B}icone.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{B}estilo.css">
<style>
.nov{{max-width:808px;margin:0 auto;padding:48px 24px 80px}}
.nov h1{{font-size:clamp(32px,4.4vw,46px);margin-bottom:10px}}
.nov .lead{{font-size:17px;margin:0 0 28px;max-width:none}}
.nov .lead a{{text-decoration:underline}}
.rel{{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px 28px;margin-bottom:20px;scroll-margin-top:84px}}
.rel h2{{font-size:22px}}
.rel h3{{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--accent);margin:20px 0 6px}}
.rel ul{{margin:0;padding-left:20px;color:var(--graphite)}}
.rel li{{margin:6px 0}}
</style>
</head>
<body>
<header class="top"><div class="wrap">
  <a class="logo" href="{B}">{ICO}AtendeFlux</a>
  <nav class="links"><a href="{B}">Início</a><a href="{B}manual/">Manual</a><a class="btn btn-p btn-sm" href="{B}baixar">Baixar</a></nav>
</div></header>
<main class="nov">
<h1>Novidades</h1>
<p class="lead">O que mudou em cada versão. A versão instalada aparece no topo das Configurações do AtendeFlux. Para atualizar, siga o <a href="{B}manual/#atualizar">manual</a>.</p>
{cartoes}
</main>
<footer class="bot"><div class="wrap">
  <span>AtendeFlux · por <a href="https://lucasmendonca.ia.br/">Lucas Mendonça</a></span>
  <span><a href="{B}">Início</a> · <a href="{B}manual/">Manual</a> · <a href="{B}baixar">Baixar</a></span>
</div></footer>
</body>
</html>
'''


def main():
    versoes = ler((RAIZ / "NOVIDADES.md").read_text(encoding="utf-8"))
    oficial = json.loads((RAIZ / "package.json").read_text(encoding="utf-8"))["version"]
    if not versoes or versoes[0][0] != oficial:
        sys.exit(f"A versão do topo do NOVIDADES.md precisa ser {oficial}, a do package.json.")
    saida = Path(sys.argv[1]) if len(sys.argv) > 1 else RAIZ / "dist/novidades/index.html"
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(pagina(versoes), encoding="utf-8")
    print(f"{saida}: {len(versoes)} versões, atual {oficial}")


if __name__ == "__main__":
    main()
