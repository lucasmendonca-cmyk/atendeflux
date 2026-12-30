# Como contribuir

- **Erro:** abra uma [issue](https://github.com/lucasmendonca-cmyk/atendeflux/issues/new?template=bug_report.yml)
  com os passos para repetir. Não cole chaves, senhas ou dados de clientes.
- **Falha de segurança:** não abra issue. Siga o [SECURITY.md](./.github/SECURITY.md).
- **Código:** para mudanças grandes, abra uma issue antes. Depois, faça um fork,
  crie uma branch a partir da `main` e envie um pull request com uma mudança só.

Antes de enviar:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

O que você enviar entra com a mesma licença do projeto, a [MIT](./LICENSE).

O AtendeFlux é baseado no [wacrm](https://github.com/ArnasDon/wacrm). Erros que
também existem lá podem ser relatados nos dois projetos.
