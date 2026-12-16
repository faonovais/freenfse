"""Tabela oficial de subclasses CNAE 2.3 do IBGE (ver `core/dados/LEIAME.md`)."""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

from django.core.exceptions import ValidationError

ARQUIVO_PADRAO = Path(__file__).resolve().parent / "dados" / "cnaes_ibge.json"


def _normalizar_busca(texto):
    decomposto = unicodedata.normalize("NFD", str(texto or ""))
    return "".join(c for c in decomposto if not unicodedata.combining(c)).lower().strip()


def normalizar_cnae(valor):
    """Mantém apenas os dígitos do código CNAE."""
    return re.sub(r"\D", "", str(valor or ""))


def formatar_cnae(valor):
    """Formata os 7 dígitos do CNAE como `0000-0/00`."""
    digitos = normalizar_cnae(valor)
    if len(digitos) != 7:
        return digitos
    return f"{digitos[:4]}-{digitos[4]}/{digitos[5:]}"


@lru_cache(maxsize=1)
def _indice():
    bruto = json.loads(ARQUIVO_PADRAO.read_text(encoding="utf-8"))
    por_codigo = {}
    for item in bruto.get("subclasses", []):
        codigo = normalizar_cnae(item.get("codigo"))
        descricao = str(item.get("descricao") or "").strip()
        if len(codigo) == 7 and descricao:
            por_codigo[codigo] = {
                "codigo": codigo,
                "codigo_formatado": formatar_cnae(codigo),
                "descricao": descricao,
                "_busca": _normalizar_busca(f"{codigo} {formatar_cnae(codigo)} {descricao}"),
            }
    return por_codigo


def origem():
    """Metadados de proveniência da tabela CNAE versionada."""
    bruto = json.loads(ARQUIVO_PADRAO.read_text(encoding="utf-8"))
    return bruto.get("origem", {})


def todos():
    """Lista ordenada de todas as subclasses CNAE (`codigo`, `codigo_formatado`, `descricao`)."""
    return [
        {
            "codigo": item["codigo"],
            "codigo_formatado": item["codigo_formatado"],
            "descricao": item["descricao"],
        }
        for item in _indice().values()
    ]


def obter(codigo):
    """Retorna os dados da subclasse CNAE (`codigo`, `codigo_formatado`, `descricao`)."""
    item = _indice().get(normalizar_cnae(codigo))
    if item is None:
        return None
    return {
        "codigo": item["codigo"],
        "codigo_formatado": item["codigo_formatado"],
        "descricao": item["descricao"],
    }


def validar_codigo_cnae(valor):
    """Valida se o CNAE tem 7 dígitos e consta da tabela oficial do IBGE."""
    codigo = normalizar_cnae(valor)
    if len(codigo) != 7:
        raise ValidationError("O código CNAE deve ter 7 dígitos.", code="cnae_invalido")
    if codigo not in _indice():
        raise ValidationError(
            f"O código CNAE {formatar_cnae(codigo)} não consta da tabela oficial do IBGE.",
            code="cnae_nao_encontrado",
        )
    return codigo


def buscar(termo="", *, limite=50):
    """Busca subclasses CNAE por código (com ou sem pontuação) ou descrição."""
    termo_norm = _normalizar_busca(termo)
    resultados = []
    for item in _indice().values():
        if not termo_norm or termo_norm in item["_busca"]:
            resultados.append(
                {
                    "codigo": item["codigo"],
                    "codigo_formatado": item["codigo_formatado"],
                    "descricao": item["descricao"],
                }
            )
            if limite and len(resultados) >= limite:
                break
    return resultados
