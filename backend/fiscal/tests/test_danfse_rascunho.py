"""DANFSe de rascunho/prévia antes da emissão (com marca d'água e sem Sefin/certificado)."""

import datetime as dt

import pytest
from django_tenants.utils import schema_context

from agendamentos.models import ModeloNfse
from conftest import cnpj_de_teste
from core.models import Municipio
from core.permissoes import Perfil
from fiscal import tasks
from fiscal.models import Nfse, ParametrosFiscais
from fiscal.services import emissao
from fiscal.services import nfse as servico_nfse
from fiscal.tests.apoio import criar_cadastros_de_teste, criar_rascunho_de_teste
from fiscal.tests.test_api_notas import NOTAS, _corpo, _emitir_pela_api

pytestmark = pytest.mark.django_db


@pytest.fixture
def fila(monkeypatch):
    """Substitui o `delay` do Celery para enfileirar e executar emissões offline nos testes."""
    from types import SimpleNamespace

    from fiscal.api import notas

    enfileiradas = []
    monkeypatch.setattr(tasks.emitir_nfse, "delay", lambda *a: enfileiradas.append(a))
    monkeypatch.setattr(notas, "transaction", SimpleNamespace(on_commit=lambda f: f()))
    return enfileiradas


def _configurar_sem_certificado(empresa):
    """Prepara município emissor sem cadastrar certificado A1 nem chamar a Sefin."""
    with schema_context(empresa.schema_name):
        Municipio.objects.get_or_create(
            codigo="2903201", defaults={"nome": "Barreiras", "uf": "BA"}
        )
        parametros = ParametrosFiscais.obter()
        parametros.codigo_municipio_emissor = "2903201"
        parametros.serie_dps = 900
        parametros.save()


def test_gerar_danfse_rascunho_da_nota_sem_certificado_e_com_marca_dagua(empresa_a):
    _configurar_sem_certificado(empresa_a)
    with schema_context(empresa_a.schema_name):
        rascunho = criar_rascunho_de_teste(valor="1500.00")

        pdf = emissao.gerar_danfse_rascunho(empresa_a, nfse=rascunho, comprimir=False)

    assert pdf.startswith(b"%PDF-")
    assert b"RASCUNHO - SEM VALOR FISCAL" in pdf
    assert b"TOMADOR FICTICIO LTDA" in pdf
    assert b"Consultoria" in pdf
    assert b"1.500,00" in pdf


def test_gerar_danfse_rascunho_a_partir_do_preparo_antes_de_gravar(empresa_a):
    _configurar_sem_certificado(empresa_a)
    with schema_context(empresa_a.schema_name):
        tomador, servico = criar_cadastros_de_teste()
        preparo = servico_nfse.preparar(
            {
                "tomador": tomador.pk,
                "servico": servico.pk,
                "competencia": dt.date(2026, 10, 1),
                "valores": {"servico": "2345.67"},
                "informacoes_complementares": "Previa antes de salvar",
            }
        )

        pdf = emissao.gerar_danfse_rascunho(empresa_a, preparo=preparo, comprimir=False)

    assert pdf.startswith(b"%PDF-")
    assert b"RASCUNHO - SEM VALOR FISCAL" in pdf
    assert b"2.345,67" in pdf
    assert b"Previa antes de salvar" in pdf


def test_gerar_danfse_rascunho_recusa_nota_autorizada(empresa_pronta, sefin, nova_nota):
    nota = nova_nota()
    emissao.transicionar(nota, Nfse.Situacao.ENVIANDO, motivo="Teste", usuario=None)
    emissao.executar_emissao(empresa_pronta, nota.pk)
    nota.refresh_from_db()

    with pytest.raises(emissao.ErroDeEmissao, match="rascunho ou rejeitada"):
        emissao.gerar_danfse_rascunho(empresa_pronta, nfse=nota)


def test_api_previa_danfse_retorna_pdf_e_valida_dados(api_de, empresa_a):
    _configurar_sem_certificado(empresa_a)
    with schema_context(empresa_a.schema_name):
        tomador, servico = criar_cadastros_de_teste()
        modelo = ModeloNfse.objects.create(
            nome="Mensal",
            tomador=tomador,
            servico=servico,
            valores={"servico": "800.00"},
            codigo_municipio_prestacao="2903201",
        )
        corpo = {
            "tomador": tomador.pk,
            "servico": servico.pk,
            "competencia": "2026-10-01",
            "valores": {"servico": "800.00"},
            "modelo": modelo.pk,
        }
    emissor = api_de(empresa_a, Perfil.EMISSOR)

    pdf = emissor.post(f"{NOTAS}previa-danfse/", corpo)
    invalido = emissor.post(f"{NOTAS}previa-danfse/", {**corpo, "valores": {"servico": "-10"}})

    assert pdf.status_code == 200 and pdf["Content-Type"] == "application/pdf"
    assert 'filename="danfse-rascunho.pdf"' in pdf["Content-Disposition"]
    assert pdf.content.startswith(b"%PDF-")
    assert invalido.status_code == 400 and "valores.servico" in invalido.json()


def test_api_consulta_pode_ver_danfse_rascunho_mas_nao_previa_danfse(api_de, empresa_a):
    _configurar_sem_certificado(empresa_a)
    with schema_context(empresa_a.schema_name):
        rascunho = criar_rascunho_de_teste(valor="700.00")
        corpo = {
            "tomador": rascunho.tomador_ref_id,
            "servico": rascunho.servico_ref_id,
            "competencia": "2026-10-01",
            "valores": {"servico": "700.00"},
        }
    consulta = api_de(empresa_a, Perfil.CONSULTA)

    negado = consulta.post(f"{NOTAS}previa-danfse/", corpo)
    pdf = consulta.get(f"{NOTAS}{rascunho.pk}/danfse-rascunho/")

    assert negado.status_code == 403
    assert pdf.status_code == 200 and pdf["Content-Type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF-")


def test_api_danfse_rascunho_funciona_em_rascunho_e_rejeitada_e_recusa_autorizada(
    api_de, empresa_pronta, sefin, fila
):
    emissor = api_de(empresa_pronta, Perfil.EMISSOR)

    rascunho = emissor.post(NOTAS, _corpo(empresa_pronta)).json()
    assert rascunho["acoes"]["danfse_rascunho"] is True and rascunho["acoes"]["danfse"] is False
    assert emissor.get(f"{NOTAS}{rascunho['id']}/danfse-rascunho/").status_code == 200

    sefin.proximas(("rejeitar", [("E0160", "Erro de teste")]))
    rejeitada = _emitir_pela_api(emissor, empresa_pronta, fila, rascunho["id"])
    assert rejeitada["situacao"] == "rejeitada"
    assert rejeitada["acoes"]["danfse_rascunho"] is True
    assert emissor.get(f"{NOTAS}{rejeitada['id']}/danfse-rascunho/").status_code == 200

    autorizada = _emitir_pela_api(emissor, empresa_pronta, fila, rascunho["id"])
    assert autorizada["acoes"]["danfse_rascunho"] is False
    recusa = emissor.get(f"{NOTAS}{autorizada['id']}/danfse-rascunho/")
    assert recusa.status_code == 409 and recusa.json()["codigo"] == "danfse_indisponivel"


def test_api_previa_danfse_nao_vaza_entre_empresas(api_de, empresa_a, empresa_b):
    _configurar_sem_certificado(empresa_a)
    _configurar_sem_certificado(empresa_b)
    with schema_context(empresa_a.schema_name):
        rascunho = criar_rascunho_de_teste(valor="500.00")
    outro_emissor = api_de(empresa_b, Perfil.EMISSOR)

    assert outro_emissor.get(f"{NOTAS}{rascunho.pk}/danfse-rascunho/").status_code == 404
    # Garante que nenhuma empresa fictícia ficou em produção
    assert empresa_a.cnpj != cnpj_de_teste("999999990001")


def test_danfse_rascunho_exibe_endereco_telefone_e_im_da_empresa(empresa_a):
    _configurar_sem_certificado(empresa_a)
    empresa_a.inscricao_municipal = "987654"
    empresa_a.telefone = "7736110000"
    empresa_a.cep = "47800100"
    empresa_a.logradouro = "Av. Brasil"
    empresa_a.numero = "500"
    empresa_a.complemento = "Sala 10"
    empresa_a.bairro = "Centro"
    empresa_a.save()

    with schema_context(empresa_a.schema_name):
        rascunho = criar_rascunho_de_teste(valor="1500.00")
        pdf = emissao.gerar_danfse_rascunho(empresa_a, nfse=rascunho, comprimir=False)

    assert b"987654" in pdf
    assert b"7736110000" in pdf
    assert b"Av. Brasil, 500, Sala 10, Centro" in pdf
    assert b"47800-100" in pdf
