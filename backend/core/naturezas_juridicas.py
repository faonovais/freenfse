"""Tabela oficial de Natureza Jurídica CONCLA/RFB (ver `core/dados/LEIAME.md`)."""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

from django.core.exceptions import ValidationError

ARQUIVO_PADRAO = Path(__file__).resolve().parent / "dados" / "naturezas_juridicas.json"


def _normalizar_busca(texto):
    decomposto = unicodedata.normalize("NFD", str(texto or ""))
    return "".join(c for c in decomposto if not unicodedata.combining(c)).lower().strip()


def normalizar_codigo(valor):
    """Mantém apenas os dígitos do código de natureza jurídica."""
    return re.sub(r"\D", "", str(valor or ""))


def formatar_codigo(valor):
    """Formata os 4 dígitos da natureza jurídica como `000-0`."""
    digitos = normalizar_codigo(valor)
    if len(digitos) != 4:
        return digitos
    return f"{digitos[:3]}-{digitos[3]}"


@lru_cache(maxsize=1)
def _indice():
    bruto = json.loads(ARQUIVO_PADRAO.read_text(encoding="utf-8"))
    por_codigo = {}
    for item in bruto.get("naturezas", []):
        codigo = normalizar_codigo(item.get("codigo"))
        descricao = str(item.get("descricao") or "").strip()
        grupo = str(item.get("grupo") or "").strip()
        if len(codigo) == 4 and descricao:
            por_codigo[codigo] = {
                "codigo": codigo,
                "codigo_formatado": formatar_codigo(codigo),
                "descricao": descricao,
                "grupo": grupo,
                "_busca": _normalizar_busca(f"{codigo} {formatar_codigo(codigo)} {descricao}"),
            }
    return por_codigo


def origem():
    """Metadados de proveniência da tabela de naturezas jurídicas versionada."""
    bruto = json.loads(ARQUIVO_PADRAO.read_text(encoding="utf-8"))
    return bruto.get("origem", {})


def todos():
    """Lista ordenada de naturezas jurídicas oficiais."""
    return [
        {
            "codigo": item["codigo"],
            "codigo_formatado": item["codigo_formatado"],
            "descricao": item["descricao"],
            "grupo": item["grupo"],
        }
        for item in _indice().values()
    ]


def obter(codigo):
    """Retorna os dados da natureza jurídica pelo código de 4 dígitos, ou `None`."""
    item = _indice().get(normalizar_codigo(codigo))
    if item is None:
        return None
    return {
        "codigo": item["codigo"],
        "codigo_formatado": item["codigo_formatado"],
        "descricao": item["descricao"],
        "grupo": item["grupo"],
    }


def validar_codigo_natureza_juridica(valor):
    """Valida se o código tem 4 dígitos e consta da tabela oficial CONCLA/RFB."""
    codigo = normalizar_codigo(valor)
    if len(codigo) != 4:
        raise ValidationError(
            "O código de natureza jurídica deve ter 4 dígitos.",
            code="natureza_juridica_invalida",
        )
    if codigo not in _indice():
        raise ValidationError(
            f"A natureza jurídica {formatar_codigo(codigo)} não consta da tabela oficial.",
            code="natureza_juridica_nao_encontrada",
        )
    return codigo


def buscar(termo="", *, limite=50):
    """Busca naturezas jurídicas por código (com ou sem hífen) ou descrição."""
    partes = _normalizar_busca(termo).split()
    resultados = []
    for item in _indice().values():
        if not partes or all(parte in item["_busca"] for parte in partes):
            resultados.append(
                {
                    "codigo": item["codigo"],
                    "codigo_formatado": item["codigo_formatado"],
                    "descricao": item["descricao"],
                    "grupo": item["grupo"],
                }
            )
            if limite and len(resultados) >= limite:
                break
    return resultados
