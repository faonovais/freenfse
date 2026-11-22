---
name: freenfse-dev
description: >-
  Executa o desenvolvimento e os testes de UMA issue do freenfse no branch da sprint,
  atualizando o status no GitHub Project #4 e registrando atividades na issue.
  Use quando o usuário pedir para implementar/desenvolver a próxima tarefa da sprint ou uma issue específica.
---

# freenfse — Desenvolvimento e Testes (DEV)

Gerencia a implementação, o Git local e a validação (lint, migrações e testes) de **uma** issue da sprint corrente, respeitando integralmente `GUIDELINES.md`.

**Proibição arquitetural:** não carregue o backlog inteiro; opere apenas na issue selecionada do plano `.agents/plano-execucao-atual.md` (ou passada explicitamente como argumento).

## Fonte dos parâmetros (plano primeiro, argumentos como override)

- **Modo padrão (sem argumentos):** leia `.agents/plano-execucao-atual.md` e obtenha `sprint_numero`, `sprint_slug`, `branch` e a tabela de issues.
  - Consulte o status atual das issues do plano via `python .agents/skills/freenfse-planning/scripts/gh_project.py list --json` (ou `gh issue view <N> --json state`) e escolha a **primeira** issue cujo status no Projeto #4 **não** seja `In review` nem `Done` (e que esteja `OPEN`).
  - **Anuncie ao usuário** qual issue foi selecionada (`#<N> | <Título>`) antes de começar.
  - Se todas já estiverem em `In review` ou `Done`, informe que a sprint está pronta para `freenfse-deploy` / `freenfse-release` e encerre.
- **Override manual:** se o usuário indicar `#<ISSUE>` (e opcionalmente `<N>` e `<SLUG>`), opere nessa issue específica.
- **Guarda:** se não houver `.agents/plano-execucao-atual.md` nem issue informada, oriente rodar `freenfse-planning` (`sprint-proxima`) ou informar a issue desejada.

---

## Fase 1: Setup de Git e Status

1. **Atualizar status no Projeto #4 → `In progress`:**
   ```bash
   python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N_ISSUE> --status "In progress"
   ```
2. **Sincronizar `main` e entrar no branch da sprint:**
   ```bash
   git checkout main
   git pull --ff-only
   git checkout -b sprint-<N>-<SLUG> 2>$null; if ($LASTEXITCODE -ne 0) { git checkout sprint-<N>-<SLUG> }
   ```
   *(Se não estiver usando sprint, crie/use `fix/issue-<N_ISSUE>` ou `feat/issue-<N_ISSUE>`.)*
3. **Atualizar `VERSION` no início da sprint (idempotente):**
   Formato `0.<N>.0` (quando em branch de sprint `sprint-<N>-...`). Só altera e comita se `VERSION` ainda não estiver em `0.<N>.0`:
   `Sprint <N> — versão 0.<N>.0`.
4. Confirme `git branch --show-current` antes de editar código.

---

## Fase 2: Desenvolvimento (conforme `GUIDELINES.md`)

1. Leia a descrição completa e comentários da issue: `gh issue view <N_ISSUE> --comments`.
2. Localize os arquivos relevantes com `rg` / busca antes de ler.
3. Implemente a correção ou feature seguindo as camadas do projeto (`models` → `services` → `api` → `React`), mantendo isolamento multi-tenant (`schema_context`) e `PermissaoPorOperacao`.
4. **Regra obrigatória (`GUIDELINES.md` §7):** toda correção e toda feature deve incluir **teste de regressão**.

---

## Fase 3: Validação e Testes (Circuit Breaker de 3 tentativas)

Rode apenas as suítes pertinentes ao que foi alterado (e a suíte completa do componente antes de concluir):

- **Backend** (em `backend/`):
  - `ruff check .`
  - `ruff format --check .`
  - `python manage.py makemigrations --check --dry-run`
  - `pytest`
- **Frontend** (em `frontend/`):
  - `npm run lint`
  - `npm test`
  - `npm run build`
- **Instalador** (em `instalador/`, se alterado):
  - `python -m pytest`
  - `ruff check --config instalador/ruff.toml instalador`

**REGRA (CIRCUIT BREAKER):** máximo de **3 execuções** de correção/reteste para uma falha persistente.
- **Passou antes do limite:** siga para a Fase 4.
- **Falhou 3 vezes seguidas:** **PARE.** Comente o erro técnico na issue (`gh issue comment <N_ISSUE>`) e solicite intervenção humana.

---

## Fase 4: Conclusão do desenvolvimento da issue

1. Revise o diff (`git status`, `git diff --stat main`). Nunca versione segredos ou dados reais (`GUIDELINES.md` §9).
2. Faça commit objetivo em português referenciando a issue (`Refs #<N_ISSUE>`).
3. **Atualizar status no Projeto #4 → `In review`:**
   ```bash
   python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N_ISSUE> --status "In review"
   ```
4. **Registrar atividades e alterações técnicas na issue:**
   ```bash
   gh issue comment <N_ISSUE> --body-file -
   ```
   O comentário deve conter obrigatoriamente duas seções:
   - **`## Atividades desenvolvidas`**: lista de tópicos em linguagem natural e simples, descrevendo o que foi alterado na issue sem entrar em detalhes de código ou termos técnicos excessivos (voltada para líderes de projeto que precisam de uma visão conceitual das alterações).
   - **`## Alterações realizadas`**: resumo técnico para desenvolvedores do time, com termos técnicos, principais arquivos alterados, o que foi feito de forma resumida e os comandos de teste executados com resultado. Formate nomes de arquivos e códigos/símbolos de programação como código na sintaxe markdown (ex.: `` `caminho/arquivo.py` ``, `` `nome_funcao()` ``).
5. **Handoff:** informe que, quando todas as issues da sprint estiverem em `In review`, o próximo passo é rodar `freenfse-deploy` para validação local em `http://localhost:8080/` e depois `freenfse-release`.
