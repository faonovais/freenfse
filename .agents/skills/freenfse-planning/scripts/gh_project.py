#!/usr/bin/env python3
"""Helper CLI para automatizar operações no GitHub Project #4 (Free NFSe).

Usa exclusivamente a stdlib e o binário `gh` já autenticado.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

CONFIG_PATH = Path(__file__).resolve().parent.parent / "references" / "project-config.json"


def load_config() -> dict:
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def run_gh(args: list[str]) -> str:
    proc = subprocess.run(
        ["gh", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr or proc.stdout)
        sys.exit(proc.returncode)
    return proc.stdout


def list_items(cfg: dict, status: str | None, limit: int) -> list[dict]:
    raw = run_gh(
        [
            "project",
            "item-list",
            str(cfg["project_number"]),
            "--owner",
            cfg["owner"],
            "--limit",
            str(limit),
            "--format",
            "json",
        ]
    )
    items = json.loads(raw).get("items", [])
    if status:
        items = [i for i in items if i.get("status") == status]
    return items


def cmd_list(args: argparse.Namespace) -> None:
    cfg = load_config()
    items = list_items(cfg, args.status, args.limit)
    items.sort(key=lambda x: (x.get("content") or {}).get("number") or 0)
    if args.json:
        compact = [
            {
                "item_id": i["id"],
                "number": (i.get("content") or {}).get("number"),
                "title": i.get("title"),
                "status": i.get("status"),
                "priority": i.get("priority"),
                "size": i.get("size"),
                "estimate": i.get("estimate"),
                "labels": i.get("labels", []),
                "url": (i.get("content") or {}).get("url"),
            }
            for i in items
        ]
        print(json.dumps(compact, ensure_ascii=False, indent=2))
        return

    print(f"Total: {len(items)}")
    for i in items:
        num = (i.get("content") or {}).get("number")
        lbl = ",".join(i.get("labels") or []) or "-"
        prio = i.get("priority") or "-"
        size = i.get("size") or "-"
        print(f"#{num} | {i['id']} | {i.get('status')} | {prio} | {size} | [{lbl}] | {i.get('title')}")


def resolve_item_id(cfg: dict, issue_number: int) -> str:
    for i in list_items(cfg, status=None, limit=200):
        if (i.get("content") or {}).get("number") == issue_number:
            return i["id"]
    raise SystemExit(f"Issue #{issue_number} não encontrada no Projeto #{cfg['project_number']}.")


def edit_field(cfg: dict, item_id: str, field_name: str, value: str) -> None:
    field = cfg["fields"][field_name]
    cmd = [
        "project",
        "item-edit",
        "--project-id",
        cfg["project_id"],
        "--id",
        item_id,
        "--field-id",
        field["id"],
    ]
    ftype = field["type"]
    if ftype == "single_select":
        option_id = field["options"].get(value)
        if not option_id:
            valid = ", ".join(field["options"].keys())
            raise SystemExit(f"Valor inválido '{value}' para {field_name}. Válidos: {valid}")
        cmd.extend(["--single-select-option-id", option_id])
    elif ftype == "number":
        cmd.extend(["--number", str(value)])
    elif ftype == "date":
        cmd.extend(["--date", str(value)])
    else:
        raise SystemExit(f"Tipo de campo não suportado: {ftype}")
    run_gh(cmd)


def cmd_add(args: argparse.Namespace) -> None:
    cfg = load_config()
    url = f"https://github.com/{cfg['repo']}/issues/{args.issue}"
    out = run_gh(
        [
            "project",
            "item-add",
            str(cfg["project_number"]),
            "--owner",
            cfg["owner"],
            "--url",
            url,
            "--format",
            "json",
        ]
    )
    item = json.loads(out)
    item_id = item["id"]
    if args.status:
        edit_field(cfg, item_id, "Status", args.status)
    if args.priority:
        edit_field(cfg, item_id, "Priority", args.priority)
    if args.size:
        edit_field(cfg, item_id, "Size", args.size)
    if args.estimate is not None:
        edit_field(cfg, item_id, "Estimate", str(args.estimate))
    print(json.dumps({"issue": args.issue, "item_id": item_id}, ensure_ascii=False))


def cmd_set(args: argparse.Namespace) -> None:
    cfg = load_config()
    item_id = args.item_id or resolve_item_id(cfg, args.issue)
    updates = [
        ("Status", args.status),
        ("Priority", args.priority),
        ("Size", args.size),
        ("Estimate", str(args.estimate) if args.estimate is not None else None),
        ("Start date", args.start_date),
        ("Target date", args.target_date),
    ]
    applied = {}
    for field_name, val in updates:
        if val is not None:
            edit_field(cfg, item_id, field_name, val)
            applied[field_name] = val
    print(json.dumps({"item_id": item_id, "updated": applied}, ensure_ascii=False))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Automação do GitHub Project #4 (Free NFSe)")
    sub = parser.add_subparsers(dest="command", required=True)

    p_list = sub.add_parser("list", help="Listar itens do projeto")
    p_list.add_argument("--status", help="Filtrar por status (Backlog, Ready, In progress, In review, Done)")
    p_list.add_argument("--limit", type=int, default=100)
    p_list.add_argument("--json", action="store_true")
    p_list.set_defaults(func=cmd_list)

    p_add = sub.add_parser("add", help="Adicionar issue ao projeto e opcionalmente definir campos")
    p_add.add_argument("--issue", type=int, required=True)
    p_add.add_argument("--status", default="Backlog")
    p_add.add_argument("--priority")
    p_add.add_argument("--size")
    p_add.add_argument("--estimate", type=float)
    p_add.set_defaults(func=cmd_add)

    p_set = sub.add_parser("set", help="Atualizar campos de um item no projeto")
    target = p_set.add_mutually_exclusive_group(required=True)
    target.add_argument("--issue", type=int, help="Número da issue")
    target.add_argument("--item-id", help="ID do item (PVTI_...)")
    p_set.add_argument("--status")
    p_set.add_argument("--priority")
    p_set.add_argument("--size")
    p_set.add_argument("--estimate", type=float)
    p_set.add_argument("--start-date", help="YYYY-MM-DD")
    p_set.add_argument("--target-date", help="YYYY-MM-DD")
    p_set.set_defaults(func=cmd_set)

    return parser


if __name__ == "__main__":
    ns = build_parser().parse_args()
    ns.func(ns)
