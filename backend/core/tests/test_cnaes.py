"""Testes da tabela oficial CNAE 2.3 do IBGE e sua validação em serviços oficiais."""

import hashlib
from pathlib import Path

import pytest
from django.core.exceptions import ValidationError

from core import cnaes
from core.models import ServicoOficial


def test_tabela_cnaes_integra_e_bate_com_leiame():
    arquivo = Path(cnaes.ARQUIVO_PADRAO)
    leiame = (arquivo.parent / "LEIAME.md").read_text(encoding="utf-8")
    sha = hashlib.sha256(arquivo.read_bytes()).hexdigest()

    assert sha in leiame
    lista = cnaes.todos()
    assert len(lista) >= 1300
    assert cnaes.obter("6201-5/01")["codigo"] == "6201501"
    assert "programas de computador" in cnaes.obter("6201501")["descricao"].lower()


def test_formatacao_validacao_e_busca_de_cnae():
    assert cnaes.formatar_cnae("6201501") == "6201-5/01"
    assert cnaes.validar_codigo_cnae("6201-5/01") == "6201501"
    assert any(c["codigo"] == "6201501" for c in cnaes.buscar("6201-5"))

    with pytest.raises(ValidationError):
        cnaes.validar_codigo_cnae("123")
    with pytest.raises(ValidationError):
        cnaes.validar_codigo_cnae("9999999")


@pytest.mark.django_db
def test_servico_oficial_preenche_descricao_cnae_e_filtra_na_api(cliente_de, master, empresa_a):
    api = cliente_de(master)
    cab = {"HTTP_X_EMPRESA": str(empresa_a.pk)}
    criado = api.post(
        "/api/fiscal/servicos-oficiais/",
        {
            "codigo_cnae": "6201501",
            "codigo_tributacao_nacional": "010101",
            "nbs": "115021000",
            "cst_ibs_cbs": "000",
            "c_class_trib": "000001",
            "codigo_indicador_operacao": "100301",
        },
        format="json",
        **cab,
    )
    assert criado.status_code == 201, criado.json()

    lista = api.get("/api/fiscal/servicos-oficiais/", {"busca": "6201-5/01"}, **cab)
    assert lista.status_code == 200
    assert len(lista.json()) == 1
    assert lista.json()[0]["codigo_cnae"] == "6201501"
    assert ServicoOficial.objects.get(pk=criado.json()["id"]).cnae_formatado == "6201-5/01"


@pytest.mark.django_db
def test_servico_oficial_legado_sem_cnae_pode_ser_inativado_e_fica_por_ultimo(
    cliente_de, master, empresa_a
):
    legado = ServicoOficial.objects.create(
        codigo_cnae="",
        codigo_tributacao_nacional="010101",
        nbs="115021000",
        cst_ibs_cbs="000",
        c_class_trib="000001",
        codigo_indicador_operacao="100301",
        ativo=True,
    )
    com_cnae = ServicoOficial(
        codigo_cnae="6201501",
        codigo_tributacao_nacional="010101",
        nbs="115021000",
        cst_ibs_cbs="000",
        c_class_trib="000001",
        codigo_indicador_operacao="100301",
        ativo=True,
    )
    com_cnae.full_clean()
    com_cnae.save()
    empresa_a.servicos_oficiais.add(legado, com_cnae)

    api = cliente_de(master)
    cab = {"HTTP_X_EMPRESA": str(empresa_a.pk)}

    lista_fiscal = api.get("/api/fiscal/servicos-oficiais/", **cab)
    assert lista_fiscal.status_code == 200
    assert [item["id"] for item in lista_fiscal.json()] == [com_cnae.pk, legado.pk]

    lista_global = api.get("/api/admin-global/empresas/servicos-oficiais/")
    assert lista_global.status_code == 200
    assert [item["id"] for item in lista_global.json()] == [com_cnae.pk, legado.pk]

    lista_cadastros = api.get("/api/cadastros/servicos/oficiais-disponiveis/", **cab)
    assert lista_cadastros.status_code == 200
    assert [item["id"] for item in lista_cadastros.json()] == [com_cnae.pk, legado.pk]

    inativado = api.patch(
        f"/api/fiscal/servicos-oficiais/{legado.pk}/",
        {"ativo": False},
        format="json",
        **cab,
    )
    assert inativado.status_code == 200, inativado.json()
    assert inativado.json()["ativo"] is False

    reativado = api.patch(
        f"/api/fiscal/servicos-oficiais/{legado.pk}/",
        {"ativo": True},
        format="json",
        **cab,
    )
    assert reativado.status_code == 200, reativado.json()
    assert reativado.json()["ativo"] is True

    # Alterar outros campos de um legado continua exigindo CNAE válido.
    sem_cnae = api.patch(
        f"/api/fiscal/servicos-oficiais/{legado.pk}/",
        {"nbs": "115022000"},
        format="json",
        **cab,
    )
    assert sem_cnae.status_code == 400
    assert "codigo_cnae" in sem_cnae.json()

    # Informar o CNAE preenche a descrição oficial e libera a edição completa.
    regularizado = api.patch(
        f"/api/fiscal/servicos-oficiais/{legado.pk}/",
        {"codigo_cnae": "6202-3/00"},
        format="json",
        **cab,
    )
    assert regularizado.status_code == 200, regularizado.json()
    assert regularizado.json()["codigo_cnae"] == "6202300"
    assert regularizado.json()["descricao_cnae"]
