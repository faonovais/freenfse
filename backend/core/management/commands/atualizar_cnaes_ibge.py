"""Atualiza a tabela versionada de subclasses CNAE 2.3 a partir da API oficial do IBGE."""

import datetime as dt
import hashlib
import json
import re
from pathlib import Path

import requests
from django.core.management.base import BaseCommand, CommandError

PASTA_DOS_DADOS = Path(__file__).resolve().parents[2] / "dados"
URL_SUBCLASSES_IBGE = "https://servicodados.ibge.gov.br/api/v2/cnae/subclasses"


class Command(BaseCommand):
    """Baixa as subclasses CNAE 2.3 do IBGE e grava `core/dados/cnaes_ibge.json`."""

    help = (
        "Consulta a API oficial de dados abertos do IBGE (CNAE 2.3 subclasses) e grava "
        "core/dados/cnaes_ibge.json para validação e sugestão offline no cadastro."
    )

    def add_arguments(self, parser):
        """Permite definir a pasta de saída."""
        parser.add_argument("--saida", help="Pasta de saída (padrão: core/dados).")

    def handle(self, *args, **opcoes):
        """Baixa, valida e grava a tabela ordenada de subclasses CNAE."""
        try:
            resposta = requests.get(URL_SUBCLASSES_IBGE, timeout=30)
            resposta.raise_for_status()
            bruto = resposta.json()
        except (requests.RequestException, ValueError) as erro:
            raise CommandError(f"Falha ao consultar a API CNAE do IBGE: {erro}") from erro

        if not isinstance(bruto, list) or len(bruto) < 1000:
            raise CommandError("Resposta inesperada da API CNAE do IBGE.")

        mapa = {}
        for item in bruto:
            codigo = re.sub(r"\D", "", str(item.get("id") or ""))
            descricao = " ".join(str(item.get("descricao") or "").split())
            if len(codigo) != 7 or not descricao:
                raise CommandError(f"Registro CNAE inválido retornado pelo IBGE: {item!r}")
            mapa[codigo] = descricao

        subclasses = [
            {"codigo": codigo, "descricao": mapa[codigo]} for codigo in sorted(mapa.keys())
        ]
        destino = Path(opcoes["saida"] or PASTA_DOS_DADOS) / "cnaes_ibge.json"
        destino.parent.mkdir(parents=True, exist_ok=True)

        conteudo = {
            "origem": {
                "documento": "IBGE — CNAE 2.3 Subclasses (dados abertos)",
                "url": URL_SUBCLASSES_IBGE,
                "obtido_em": dt.date.today().isoformat(),
                "total": len(subclasses),
            },
            "subclasses": subclasses,
        }
        texto = json.dumps(conteudo, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
        destino.write_text(texto, encoding="utf-8")
        sha = hashlib.sha256(destino.read_bytes()).hexdigest()
        self.stdout.write(f"cnaes_ibge.json: {len(subclasses)} subclasses, SHA-256 {sha}")
