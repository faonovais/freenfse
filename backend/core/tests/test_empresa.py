"""Testes das naturezas jurídicas oficiais e validações cadastrais da Empresa."""

import datetime as dt

import pytest
from django.core.exceptions import ValidationError

from conftest import CNPJ_A
from core import naturezas_juridicas
from core.models import Empresa

pytestmark = pytest.mark.django_db


def test_naturezas_juridicas_oficiais_carregam_92_registros():
    todas = naturezas_juridicas.todos()
    assert len(todas) == 92
    assert len({item["codigo"] for item in todas}) == 92

    ltda = naturezas_juridicas.obter("206-2")
    assert ltda is not None
    assert ltda["codigo"] == "2062"
    assert ltda["codigo_formatado"] == "206-2"
    assert ltda["descricao"] == "Sociedade Empresária Limitada"

    busca = naturezas_juridicas.buscar("empresario individual")
    assert any(item["codigo"] == "2135" for item in busca)


def test_validacao_codigo_natureza_juridica_recusa_invalido():
    with pytest.raises(ValidationError, match="4 dígitos"):
        naturezas_juridicas.validar_codigo_natureza_juridica("206")
    with pytest.raises(ValidationError, match="não consta da tabela oficial"):
        naturezas_juridicas.validar_codigo_natureza_juridica("9999")


def test_empresa_alias_nome_exibicao_para_nome_fantasia():
    empresa = Empresa(razao_social="Alfa Ltda", nome_exibicao="Alfa", cnpj=CNPJ_A)
    assert empresa.nome_fantasia == "Alfa"
    assert empresa.nome_exibicao == "Alfa"
    empresa.nome_exibicao = "Alfa Sul"
    assert empresa.nome_fantasia == "Alfa Sul"


def test_empresa_clean_valida_codigos_oficiais_e_coerencia_tributaria(municipios_basicos):
    empresa = Empresa(
        razao_social="Beta Sistemas Ltda",
        nome_fantasia="Beta Sistemas",
        cnpj=CNPJ_A,
        data_abertura=dt.date(2020, 5, 10),
        porte=Empresa.Porte.ME,
        codigo_natureza_juridica="206-2",
        cnae_principal="6201-5/01",
        cnaes_secundarios=["6202-3/00", "6202300", "6209-1/00"],
        cep="29032-000",
        codigo_municipio="2903201",
        email="contato@beta.exemplo.test",
        telefone="(77) 3611-2233",
        optante_simples=True,
        forma_apuracao=Empresa.FormaApuracao.SIMPLES_NACIONAL,
        regime_apuracao_simples=Empresa.RegimeApuracaoSimples.FEDERAIS_E_MUNICIPAL_PELO_SIMPLES,
    )
    empresa.clean()

    assert empresa.codigo_natureza_juridica == "2062"
    assert empresa.cnae_principal == "6201501"
    assert empresa.cnaes_secundarios == ["6202300", "6209100"]
    assert empresa.cep == "29032000"
    assert empresa.telefone == "7736112233"


def test_empresa_clean_recusa_inconsistencias(municipios_basicos):
    amanha = dt.date.today() + dt.timedelta(days=1)
    empresa = Empresa(
        razao_social="Beta Ltda",
        cnpj=CNPJ_A,
        data_abertura=amanha,
        codigo_natureza_juridica="9999",
        cnae_principal="6201501",
        cnaes_secundarios=["6201501"],
        cep="123",
        telefone="999",
        codigo_municipio="9999999",
        email="invalido",
        optante_simples=False,
        forma_apuracao=Empresa.FormaApuracao.SIMPLES_NACIONAL,
    )
    with pytest.raises(ValidationError) as exc:
        empresa.clean()

    campos = set(exc.value.message_dict)
    assert campos == {
        "data_abertura",
        "codigo_natureza_juridica",
        "cnaes_secundarios",
        "cep",
        "telefone",
        "codigo_municipio",
        "email",
        "optante_simples",
        "regime_apuracao_simples",
    }
