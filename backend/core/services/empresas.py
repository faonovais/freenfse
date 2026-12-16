"""Cadastro de empresas (operação do Master)."""

import datetime as dt

from django.db import transaction
from django_tenants.utils import schema_context

from core.models import Empresa, LogAuditoria
from core.services import auditoria

Acao = LogAuditoria.Acao

CAMPOS_TEXTO_EMPRESA = (
    "razao_social",
    "nome_fantasia",
    "logradouro",
    "numero",
    "complemento",
    "bairro",
    "inscricao_municipal",
    "email",
)

CAMPOS_EMPRESA = (
    "razao_social",
    "nome_fantasia",
    "cnpj",
    "data_abertura",
    "porte",
    "codigo_natureza_juridica",
    "cnae_principal",
    "cnaes_secundarios",
    "cep",
    "logradouro",
    "numero",
    "complemento",
    "bairro",
    "codigo_municipio",
    "inscricao_municipal",
    "email",
    "telefone",
    "optante_simples",
    "forma_apuracao",
    "regime_apuracao_simples",
    "ativo",
)

CAMPOS_TRIBUTACAO_EMPRESA = frozenset(
    {"optante_simples", "forma_apuracao", "regime_apuracao_simples"}
)

CAMPOS_FISCAIS_SINCRONIZAVEIS = (
    "codigo_municipio",
    *CAMPOS_TRIBUTACAO_EMPRESA,
)


def _normalizar_alias_nome(campos):
    dados = dict(campos)
    if "nome_exibicao" in dados:
        legado = dados.pop("nome_exibicao")
        if "nome_fantasia" not in dados:
            dados["nome_fantasia"] = legado
    for campo in CAMPOS_TEXTO_EMPRESA:
        if campo in dados and dados[campo] is not None:
            dados[campo] = str(dados[campo]).strip()
    return dados


def _para_json(valor):
    if isinstance(valor, dt.date | dt.datetime):
        return valor.isoformat()
    return valor


def _regime_de_forma(forma_apuracao):
    if forma_apuracao == Empresa.FormaApuracao.IMUNE_ISENTA:
        return "outro"
    return forma_apuracao or "outro"


def _sincronizar_parametros_fiscais(empresa, *, campos_alterados, request=None):
    """Espelha apenas os grupos alterados de município emissor e tributação no tenant."""
    if not empresa.schema_name or empresa.schema_name == "public" or not campos_alterados:
        return
    campos_alterados = set(campos_alterados)
    sincronizar_municipio = "codigo_municipio" in campos_alterados
    sincronizar_tributacao = bool(campos_alterados & CAMPOS_TRIBUTACAO_EMPRESA)
    if not sincronizar_municipio and not sincronizar_tributacao:
        return

    from fiscal.models import ParametrosFiscais

    with schema_context(empresa.schema_name):
        parametros = ParametrosFiscais.obter()
        antes = {
            c: getattr(parametros, c)
            for c in ("codigo_municipio_emissor", "regime_tributario", "regime_apuracao_simples")
        }
        alterar = []
        if (
            sincronizar_municipio
            and parametros.codigo_municipio_emissor != empresa.codigo_municipio
        ):
            parametros.codigo_municipio_emissor = empresa.codigo_municipio
            alterar.append("codigo_municipio_emissor")
        if sincronizar_tributacao:
            regime = _regime_de_forma(empresa.forma_apuracao)
            apuracao = (
                empresa.regime_apuracao_simples
                if regime == ParametrosFiscais.RegimeTributario.SIMPLES_NACIONAL
                else None
            )
            if parametros.regime_tributario != regime:
                parametros.regime_tributario = regime
                alterar.append("regime_tributario")
            if parametros.regime_apuracao_simples != apuracao:
                parametros.regime_apuracao_simples = apuracao
                alterar.append("regime_apuracao_simples")
        if alterar:
            parametros.clean()
            parametros.save(update_fields=[*alterar, "atualizado_em"])
            auditoria.registrar(
                Acao.PARAMETROS_ALTERADOS,
                request=request,
                empresa=empresa,
                alvo="parametros-fiscais",
                detalhes={
                    "origem": "sincronizacao",
                    "alterados": {
                        campo: {"de": antes[campo], "para": getattr(parametros, campo)}
                        for campo in alterar
                    },
                },
            )


def criar_empresa(
    *,
    razao_social,
    cnpj,
    servicos_oficiais=None,
    request=None,
    **campos,
):
    """Cria a empresa e o schema dedicado dela no PostgreSQL, e registra na auditoria."""
    # O schema é criado pelo django-tenants ao salvar; fica fora da transação do
    # registro de auditoria para um erro de DDL não deixar auditoria órfã.
    dados = _normalizar_alias_nome({"razao_social": razao_social, "cnpj": cnpj, **campos})
    dados_modelo = {c: dados[c] for c in CAMPOS_EMPRESA if c in dados}
    empresa = Empresa(**dados_modelo)
    empresa.clean()
    empresa.save()
    if servicos_oficiais is not None:
        empresa.servicos_oficiais.set(servicos_oficiais)
    campos_iniciais = set()
    if empresa.codigo_municipio:
        campos_iniciais.add("codigo_municipio")
    if (
        empresa.optante_simples
        or empresa.forma_apuracao != Empresa.FormaApuracao.OUTRO
        or empresa.regime_apuracao_simples is not None
    ):
        campos_iniciais.update(CAMPOS_TRIBUTACAO_EMPRESA)
    if campos_iniciais:
        _sincronizar_parametros_fiscais(empresa, campos_alterados=campos_iniciais, request=request)
    detalhes = {"cnpj": empresa.cnpj, "razao_social": empresa.razao_social}
    if empresa.nome_fantasia:
        detalhes["nome_fantasia"] = empresa.nome_fantasia
    if servicos_oficiais:
        detalhes["servicos_oficiais"] = sorted(s.id for s in servicos_oficiais)
    auditoria.registrar(
        Acao.EMPRESA_CRIADA,
        request=request,
        empresa=empresa,
        alvo=f"Empresa:{empresa.pk}",
        detalhes=detalhes,
    )
    return empresa


@transaction.atomic
def atualizar_empresa(empresa, *, request=None, **campos):
    """Altera os dados cadastrais da empresa e sincroniza os parâmetros fiscais."""
    dados = _normalizar_alias_nome(campos)
    servicos_oficiais = dados.pop("servicos_oficiais", None)
    antes = {c: getattr(empresa, c) for c in CAMPOS_EMPRESA}
    ids_antes = (
        sorted(empresa.servicos_oficiais.values_list("id", flat=True))
        if servicos_oficiais is not None
        else None
    )
    for campo in CAMPOS_EMPRESA:
        if campo in dados:
            setattr(empresa, campo, dados[campo])
    empresa.clean()
    empresa.save()
    mudancas = {
        campo: {"de": _para_json(antes[campo]), "para": _para_json(getattr(empresa, campo))}
        for campo in CAMPOS_EMPRESA
        if antes[campo] != getattr(empresa, campo)
    }
    if servicos_oficiais is not None:
        empresa.servicos_oficiais.set(servicos_oficiais)
        ids_depois = sorted(s.id for s in servicos_oficiais)
        if ids_antes != ids_depois:
            mudancas["servicos_oficiais"] = {"de": ids_antes, "para": ids_depois}
    campos_sync = set(mudancas) & set(CAMPOS_FISCAIS_SINCRONIZAVEIS)
    if campos_sync:
        _sincronizar_parametros_fiscais(empresa, campos_alterados=campos_sync, request=request)
    auditoria.registrar(
        Acao.EMPRESA_ALTERADA,
        request=request,
        empresa=empresa,
        alvo=f"Empresa:{empresa.pk}",
        detalhes={"mudancas": mudancas},
    )
    return empresa
