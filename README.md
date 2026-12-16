# Financeiro

App de Mac para controle financeiro de MEI e pessoal. Funciona sem internet, e os dados ficam só no computador.

Este repositório guarda **só o código**. Os dados ficam em `~/Financeiro/dados.json` e as cópias em `~/Financeiro/copias`. Nenhum dos dois vem para cá.

## Instalar

Precisa de macOS 13 ou mais novo, das ferramentas da Apple (`xcode-select --install`) e do Node.

```bash
./montar.sh
```

O app vai para `~/Applications/Financeiro.app`. Na primeira vez, ele cria `~/Financeiro/dados.json` vazio e pede o saldo do banco. Para levar seus dados para outro Mac, copie esse arquivo para a mesma pasta antes de abrir o app.

Para atualizar depois: `git pull` e `./montar.sh` de novo. Os dados não mudam.

## Arquivos

- `logica.js`: regras, contas e leitura das frases ("80 mercado")
- `tela.html`: telas
- `App.swift`: janela do Mac, gravação e cópia diária
- `fin.js`: consulta e lançamento pelo terminal
- `teste.js`: testes, com dados inventados (`node teste.js`)
- `atalhos.py`: atalhos do iPhone, sem uso hoje
- `montar.sh`: monta e instala o app
