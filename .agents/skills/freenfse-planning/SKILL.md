---
name: freenfse-planning
description: >-
  Gerencia o planejamento, a triagem do backlog e a criação de sprints (Milestones) do projeto
  freenfse no GitHub Issues e GitHub Project #4 (Free NFSe) via CLI gh e script auxiliar.
  Use quando o usuário pedir para identificar demandas no código, planejar/priorizar o backlog
  ou fechar uma sprint (estágios: identificar, planejar, sprint-proxima).
---

# freenfse — Backlog e Planejamento (PLANNING)

Gerencia a análise de requisitos, a triagem de issues e o agrupamento de ciclos de entrega (Milestones) do projeto **freenfse** no GitHub (`faonovais/freenfse`, Projeto **#4 — Free NFSe**).

**Proibição arquitetural:** esta skill **não** cria branches, não comita código e não roda testes locais. Seu escopo é orquestrar o estado das issues no GitHub/Project #4 e preparar o handoff para `freenfse-dev`.

**Deliverable central (modo `sprint-proxima`):** grava o arquivo de handoff local em `.agents/plano-execucao-atual.md`, lido automaticamente por `freenfse-dev` e `freenfse-release`. Os estágios `identificar` e `planejar` **não** gravam esse arquivo.

## Estágios suportados

1. `identificar`: analisa o codebase (`TODO`/`FIXME`, `GUIDELINES.md`, issues abertas), identifica demandas ainda não cobertas e, após confirmação, cria issues no GitHub + adiciona ao Projeto #4 em `Backlog`.
2. `planejar`: lista e pontua itens em `Backlog`, recomenda de 5 a 8 itens e, após confirmação, move para `Ready` definindo `Priority`, `Size` e `Estimate`.
3. `sprint-proxima`: consome apenas os itens já em `Ready`, cria um **Milestone** no GitHub (`Sprint N — <Tema>`), vincula as issues ao Milestone, define `Start date`/`Target date` no Projeto #4 e grava `.agents/plano-execucao-atual.md`.

---

## Acesso ao GitHub e Projeto #4 (automação)

Use `gh` (autenticado com escopo `repo` e `project`) e o helper Python da skill:

```bash
python .agents/skills/freenfse-planning/scripts/gh_project.py list [--status Backlog|Ready|In progress|In review|Done] [--json]
python .agents/skills/freenfse-planning/scripts/gh_project.py add --issue <N> [--status Backlog] [--priority P0|P1|P2] [--size XS|S|M|L|XL] [--estimate <num>]
python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N> [--status ...] [--priority ...] [--size ...] [--estimate ...] [--start-date YYYY-MM-DD] [--target-date YYYY-MM-DD]
```

Os IDs fixos do Projeto #4 ficam em `.agents/skills/freenfse-planning/references/project-config.json` (não gaste tokens consultando campos via GraphQL).

### Mapeamento de campos do Projeto #4

- **Status:** `Backlog` → `Ready` → `In progress` → `In review` → `Done`
- **Priority:** `P0` (crítico/bloqueador/segurança) | `P1` (bugs relevantes/usabilidade) | `P2` (melhorias/refatoração/docs)
- **Size / Estimate / Prazo sugerido:**

| Size | Critério | Estimate (pts) | Target date (+ dias úteis) |
|---|---|---|---|
| `XS` | < 2h | 1 | +1 |
| `S` | 2h–4h | 2 | +2 |
| `M` | 0.5–1 dia | 3 | +3 |
| `L` | 1–2 dias | 5 | +5 |
| `XL` | 2+ dias | 8 | +7 |

### Regra de Labels (`GUIDELINES.md` §10)

**Nunca** crie novas labels automaticamente. Utilize apenas as 10 labels existentes no repositório:
`accessibility`, `bug`, `documentation`, `duplicate`, `enhancement`, `good first issue`, `help wanted`, `invalid`, `question`, `wontfix`.

---

## Estágio 1: `identificar`

1. **Analisar codebase:** rode `git status` e `git log --oneline -20`; busque por `TODO`, `FIXME`, `HACK`, `XXX` e eventuais inconsistências com `GUIDELINES.md`.
2. **Cruzar com issues existentes:** liste issues abertas (`gh issue list --state open --limit 100 --json number,title,labels`) para não criar duplicatas.
3. **Proposta:** apresente uma tabela `Título (≤80 caract.) | Label | Priority | Size | Resumo` e **aguarde confirmação** do usuário.
4. **Execução (após confirmação):** para cada item aprovado:
   - Crie a issue via `gh issue create --title "<TÍTULO>" --label "<LABEL>" --body-file -`
   - Adicione ao Projeto #4 via `gh_project.py add --issue <N> --status Backlog --priority <P> --size <S> --estimate <E>`.

---

## Estágio 2: `planejar`

1. **Listar backlog:** execute `python .agents/skills/freenfse-planning/scripts/gh_project.py list --status Backlog --json`.
2. **Pontuar e recomendar:** priorize seguindo:
   - Segurança / dados corrompidos / erro bloqueador em emissão (`bug` crítico): **+4** (`P0`)
   - `bug` não bloqueador: **+2** (`P1`)
   - `Priority` já definida (`P0`: +3, `P1`: +1)
   - Melhorias de fluxo principal / usabilidade (`enhancement`): **+1**
   - Itens com `question` ainda sem definição externa: sinalize como **aguardando definição** (evite mover para `Ready` sem resposta).
   Recomende de **5 a 8** itens de maior prioridade.
3. **Proposta:** exiba `#Issue | Título | Label | Priority | Size | Justificativa` e **aguarde confirmação**.
4. **Execução (após confirmação):** para cada issue confirmada, atualize via `gh_project.py set --issue <N> --status Ready --priority <P> --size <S> --estimate <E>`.

---

## Estágio 3: `sprint-proxima`

1. **Isolar escopo:** liste apenas itens em `Ready`: `python .agents/skills/freenfse-planning/scripts/gh_project.py list --status Ready --json`. Ignore itens em `Backlog`. Se não houver itens em `Ready`, oriente rodar `planejar` primeiro.
2. **Definir parâmetros da Sprint (Milestone):**
   - Consulte os milestones existentes para descobrir o próximo número `N`:
     `gh api "repos/faonovais/freenfse/milestones?state=all&per_page=100"`
     (Se não houver nenhum, comece em `N = 1` ou derive de `VERSION`.)
   - Sugira um tema coeso e um `<SLUG_SPRINT>` em `kebab-case` (ex.: `correcoes-emissao-ui`).
   - Defina `Start date` (hoje, `YYYY-MM-DD`) e `Target date` (maior prazo calculado entre os itens).
3. **Proposta:** exiba `Sprint N — <Tema>`, branch `sprint-<N>-<SLUG_SPRINT>`, período e lista de issues (`#N | Título | Size | Estimate`). **Aguarde confirmação.**
4. **Execução (após confirmação):**
   - Crie o Milestone no GitHub:
     ```bash
     gh api repos/faonovais/freenfse/milestones -X POST \
       -f title="Sprint <N> — <Tema>" \
       -f state="open" \
       -f due_on="<TARGET_DATE>T23:59:59Z" \
       -f description="Ciclo iniciado em <START_DATE>. Branch: sprint-<N>-<SLUG_SPRINT>"
     ```
   - Para cada issue da sprint:
     - Vincule ao Milestone: `gh issue edit <N_ISSUE> --milestone "Sprint <N> — <Tema>"`
     - Atualize datas no Projeto #4: `python .agents/skills/freenfse-planning/scripts/gh_project.py set --issue <N_ISSUE> --start-date <START_DATE> --target-date <TARGET_DATE>`
5. **Gravar `.agents/plano-execucao-atual.md` (obrigatório):**
   ```markdown
   # Plano de Execução — freenfse (sprint corrente)

   - sprint_numero: <N>
   - sprint_slug: <SLUG_SPRINT>
   - milestone_number: <MILESTONE_NUMBER>
   - milestone_title: Sprint <N> — <Tema>
   - branch: sprint-<N>-<SLUG_SPRINT>

   ## Tarefas
   | Issue | Item ID (Project #4) | Título |
   |---|---|---|
   | #<N1> | <PVTI_...> | <Título 1> |
   ```
6. **Handoff:** informe os próximos passos:
   - Executar `freenfse-dev` (uma execução por tarefa até todas ficarem em `In review`).
   - Executar `freenfse-deploy` para subir no Docker Compose local (`http://localhost:8080/`) e validar manualmente.
   - Executar `freenfse-release revisar` e depois `freenfse-release concluir`.
