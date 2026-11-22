---
name: freenfse-deploy
description: >-
  Implanta o working tree / branch atual do freenfse no ambiente local via Docker Compose,
  deixando a aplicação no ar em http://localhost:8080/ para validação manual.
  Use quando o usuário pedir para subir/implantar o freenfse localmente para testar.
---

# freenfse — Deploy Local de Dev (DEPLOY)

Implanta o estado atual do código (tipicamente o branch `sprint-<N>-<slug>` deixado por `freenfse-dev`) no Docker Compose local do **freenfse**, deixando a aplicação pronta para validação manual em `http://localhost:8080/`.

**Proibição arquitetural:** esta skill **não** altera status no GitHub Project #4, **não** faz commit/merge e **não** apaga volumes (`postgres`, `redis`, mídia).

## Stack alvo (`docker-compose.yml`)

- Serviços **com build**: `backend`, `worker`, `beat` (`docker/Dockerfile.backend`), `nginx` (`docker/Dockerfile.nginx` com build da SPA React).
- Serviços de infra: `postgres:18`, `redis:7`.
- Requer `.env` na raiz do repositório.

---

## Fase 0 — Pré-checagem

1. Verifique Docker ativo: `docker compose version` e `docker info`.
2. Verifique branch, working tree e `.env`:
   ```powershell
   git branch --show-current
   git status --short
   if (-not (Test-Path .env)) { Write-Error "FALTA .env — crie a partir de .env.example antes de continuar." }
   ```
3. Se faltar `.env`, **pare** e avise o usuário.

---

## Fase 1 — Build e Subida (preservando volumes)

```powershell
docker compose build backend worker beat nginx
docker compose up -d --wait --wait-timeout 180
```
*(O `backend` executa `migrate_schemas` na subida; caso precise forçar manualmente: `docker compose exec -T backend python manage.py migrate_schemas --noinput`.)*

---

## Fase 2 — Limpeza de imagens órfãs

```powershell
docker image prune -f
```

---

## Fase 3 — Smoke Test / Readiness

1. Confirme os serviços de pé:
   ```powershell
   docker compose ps
   ```
2. Verifique saúde, versão e interface em `http://localhost:8080/`:
   ```powershell
   curl.exe -fsS http://localhost:8080/api/versao/
   curl.exe -fsS http://localhost:8080/api/saude/
   curl.exe -s -o NUL -w "%{http_code}\n" http://localhost:8080/
   ```
3. Se houver falha, exiba `docker compose logs --tail=40 backend worker nginx` e **pare** para diagnóstico.

---

## Fase 4 — Relatório final

Exiba o resumo com:
- Branch implantado e commit curto (`git rev-parse --short HEAD`)
- Status dos serviços (`postgres`, `redis`, `backend`, `worker`, `beat`, `nginx`)
- Resultado de `/api/versao/`, `/api/saude/` e `http://localhost:8080/`
- Próximo passo: após validar manualmente, executar `freenfse-release revisar` e em seguida `freenfse-release concluir`.
