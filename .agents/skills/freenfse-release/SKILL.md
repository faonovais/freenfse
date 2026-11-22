---
name: freenfse-release
description: >-
  Gerencia a revisão humana, a integração segura na branch main e o encerramento de issues
  e Milestones (sprints) do freenfse no GitHub e Projeto #4.
  Use quando o usuário pedir para revisar ou concluir uma sprint/release.
---

# freenfse — Revisão e Release (RELEASE)

Gerencia a fase final do ciclo: checkpoint de revisão humana (`revisar`), integração segura na `main` (`concluir`), fechamento das issues e encerramento do Milestone da sprint.

**Proibição arquitetural:** opere apenas nas issues da sprint definidas em `.agents/plano-execucao-atual.md` (ou informadas explicitamente).

## Subcomandos

- `revisar`: apresenta o resumo de cada issue em `In review`, suas atividades desenvolvidas, alterações realizadas e o `git diff --stat main`, pedindo aprovação humana.
- `concluir`: integra o branch da sprint na `main` (`--no-ff` + `git push origin main`), fecha as issues aprovadas, move para `Done` no Projeto #4 e fecha o Milestone da sprint.

---

## Fase 1: Carregar escopo da sprint

1. Leia `.agents/plano-execucao-atual.md` para obter `sprint_numero`, `sprint_slug`, `milestone_number`, `milestone_title`, `branch` e a lista de issues.
2. Consulte os itens do plano via `python .agents/skills/freenfse-planning/scripts/gh_project.py list --json` (filtrando pelos números de issue do plano).

---

## Fluxo A: `revisar`

**Pré-requisito:** mudanças já validadas localmente via `freenfse-deploy` (`http://localhost:8080/`).

1. Para cada issue em `In review`:
   - Leia o último comentário (`gh issue view <N> --comments`) com `## Atividades desenvolvidas` e `## Alterações realizadas`.
   - Exiba:
     ```text
     ## Revisão — Sprint <N> (<milestone_title>)
     1. #<ISSUE> | <Título>
        Atividades desenvolvidas: <tópicos conceituais>
        Alterações realizadas: <resumo técnico e arquivos>
     ```
2. Mostre `git diff --stat main` para visão consolidada dos arquivos alterados.
3. Pergunte: **"Aprovar para conclusão, ou há ajustes a fazer?"**
   - **Aprovada:** mantenha em `In review` e oriente rodar `freenfse-release concluir`.
   - **Ajustes necessários:** volte o status no Projeto #4 para `In progress`:
     ```bash
     python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N_ISSUE> --status "In progress"
     ```
     e comente os ajustes solicitados na issue (`gh issue comment <N_ISSUE>`). O ciclo retorna para `freenfse-dev`.

---

## Fluxo B: `concluir`

**Só execute após aprovação humana no `revisar`.**

### 1. Conferir `VERSION` e integrar na `main`

1. Garanta que `VERSION` está em `0.<N>.0` no branch da sprint (`sprint-<N>-<SLUG>`). Se divergir, atualize e comite `Sprint <N> — versão 0.<N>.0`.
2. Faça merge seguro na `main` e push:
   ```powershell
   git checkout main
   git pull --ff-only
   git merge --no-ff sprint-<N>-<SLUG> -m "Merge Sprint <N> — <SLUG> (Refs #<IDs>)"
   git push origin main
   ```
   *(Se preferir fluxo via PR conforme `GUIDELINES.md` §10, faça `git push -u origin sprint-<N>-<SLUG>` e abra o PR com `gh pr create` referenciando `Closes #N`.)*
3. Opcionalmente, após o push da `main`, remova o branch local integrado: `git branch -d sprint-<N>-<SLUG>`.

### 2. Fechar issues e mover para `Done`

Para cada issue aprovada da sprint:
```bash
gh issue close <N_ISSUE> --comment "Concluída e integrada na main na Sprint <N>."
python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N_ISSUE> --status "Done"
```

### 3. Encerrar Milestone da Sprint

Só feche o Milestone se **100%** das issues da sprint estiverem `Done` / fechadas:
```bash
gh api "repos/faonovais/freenfse/milestones/<MILESTONE_NUMBER>" -X PATCH -f state="closed"
```
