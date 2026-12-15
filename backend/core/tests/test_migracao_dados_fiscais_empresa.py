"""Testa o backfill dos dados fiscais de empresas criadas antes da 0.4.0 (migration 0010)."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django_tenants.utils import schema_context

from fiscal.models import ParametrosFiscais

pytestmark = pytest.mark.django_db


def _migrar(alvo):
    executor = MigrationExecutor(connection)
    executor.migrate(alvo)
    return MigrationExecutor(connection).loader.project_state(alvo).apps


def test_migracao_0010_preenche_empresas_legadas_sem_sobrescrever_ja_preenchidas(
    empresa_a, empresa_b
):
    with schema_context(empresa_a.schema_name):
        ParametrosFiscais.objects.update_or_create(
            pk=1,
            defaults={
                "codigo_municipio_emissor": "2903201",
                "regime_tributario": "simples_nacional",
                "regime_apuracao_simples": 1,
            },
        )
    with schema_context(empresa_b.schema_name):
        ParametrosFiscais.objects.update_or_create(
            pk=1,
            defaults={
                "codigo_municipio_emissor": "2101400",
                "regime_tributario": "outro",
                "regime_apuracao_simples": None,
            },
        )

    with schema_context("public"):
        try:
            antigo = _migrar([("core", "0009_empresa_dados_cadastrais")])
            EmpresaAntiga = antigo.get_model("core", "Empresa")
            EmpresaAntiga.objects.filter(pk=empresa_a.pk).update(
                codigo_municipio="",
                optante_simples=False,
                forma_apuracao="outro",
                regime_apuracao_simples=None,
            )
            EmpresaAntiga.objects.filter(pk=empresa_b.pk).update(
                codigo_municipio="3550308",
                optante_simples=False,
                forma_apuracao="imune_isenta",
                regime_apuracao_simples=None,
            )

            atual = _migrar([("core", "0010_preencher_dados_fiscais_empresas")])
            EmpresaAtual = atual.get_model("core", "Empresa")

            a = EmpresaAtual.objects.get(pk=empresa_a.pk)
            assert a.codigo_municipio == "2903201"
            assert a.optante_simples is True
            assert a.forma_apuracao == "simples_nacional"
            assert a.regime_apuracao_simples == 1

            b = EmpresaAtual.objects.get(pk=empresa_b.pk)
            assert b.codigo_municipio == "3550308"
            assert b.optante_simples is False
            assert b.forma_apuracao == "imune_isenta"
            assert b.regime_apuracao_simples is None
        finally:
            _migrar([("core", "0011_servicooficial_ordenacao_cnae")])
