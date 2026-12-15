"""Cadastro e catálogo oficial de serviços (CNAE + LC 116 + NBS + IBS/CBS)."""

import re
from collections import defaultdict
from functools import lru_cache

from core import cnaes
from fiscal.referencias import classificacao, incidencia, indop, local_fornecimento


def _apenas_digitos(valor):
    return re.sub(r"\D", "", str(valor or ""))


def _formatar_lc116(digitos):
    return f"{digitos[:2]}.{digitos[2:4]}.{digitos[4:6]}" if len(digitos) == 6 else digitos


def _formatar_nbs(digitos):
    if len(digitos) == 9:
        return f"{digitos[0]}.{digitos[1:5]}.{digitos[5:7]}.{digitos[7:]}"
    return digitos


@lru_cache(maxsize=1)
def _catalogo_base():
    """Indexa combinações válidas de LC 116 × NBS × cIndOp (Anexos VI/VIII) e cClassTrib NFS-e."""
    classificacoes_nfse = tuple(
        sorted(
            (
                {
                    "codigo": regra.codigo,
                    "cst": regra.codigo[:3],
                    "descricao": regra.descricao,
                    "exige_grupo_ibs_cbs": regra.exige_grupo_ibs_cbs,
                }
                for regra in classificacao.todas().values()
                if regra.aceita_nfse
            ),
            key=lambda item: item["codigo"],
        )
    )
    codigos_aceitos = {item["codigo"] for item in classificacoes_nfse}
    csts_nfse = tuple(sorted({item["cst"] for item in classificacoes_nfse}))

    regras = {
        _apenas_digitos(codigo): regra for codigo, regra in incidencia.todas_as_regras().items()
    }
    for chave_anexo in indop._tabela()["itens"]:
        digitos_anexo = _apenas_digitos(chave_anexo)
        if len(digitos_anexo) == 6:
            regras.setdefault(digitos_anexo, incidencia.SEM_INCIDENCIA)

    itens_validos = {}
    triplas = []
    for digitos, regra in sorted(regras.items()):
        _chave, por_nbs = indop._por_nbs(digitos)
        if not por_nbs:
            continue
        triplas_item = []
        nbs_com_indop_valido = set()
        for nbs_cod, por_indop in sorted(por_nbs.items()):
            for indop_cod, classes in sorted(por_indop.items()):
                if indop.violacoes_do_indicador(digitos, indop_cod):
                    continue
                classes_validas = tuple(sorted(c for c in classes if c in codigos_aceitos))
                triplas_item.append((digitos, nbs_cod, indop_cod, classes_validas))
                nbs_com_indop_valido.add(nbs_cod)
        if not triplas_item:
            continue
        triplas.extend(triplas_item)
        itens_validos[digitos] = {
            "codigo": digitos,
            "codigo_formatado": _formatar_lc116(digitos),
            "regra_incidencia": regra,
            "descricao": incidencia.DESCRICAO.get(regra, ""),
            "nbs_disponiveis": len(nbs_com_indop_valido),
        }

    return itens_validos, tuple(triplas), classificacoes_nfse, csts_nfse


def _bate(valor, filtro, tamanho_completo):
    if not filtro:
        return True
    if len(filtro) >= tamanho_completo:
        return valor == filtro[:tamanho_completo]
    return valor.startswith(filtro)


def _cnaes_ordenados(empresa):
    """Lista CNAEs oficiais destacando no topo o principal e os secundários da empresa."""
    cnaes_empresa = []
    if empresa is not None:
        principal = cnaes.normalizar_cnae(getattr(empresa, "cnae_principal", ""))
        if principal:
            cnaes_empresa.append(principal)
        for secundario in getattr(empresa, "cnaes_secundarios", None) or []:
            normalizado = cnaes.normalizar_cnae(secundario)
            if normalizado and normalizado not in cnaes_empresa:
                cnaes_empresa.append(normalizado)
    ordem = {codigo: idx for idx, codigo in enumerate(cnaes_empresa)}
    lista = [{**item, "da_empresa": item["codigo"] in ordem} for item in cnaes.todos()]
    if ordem:
        lista.sort(key=lambda item: (0 if item["da_empresa"] else 1, ordem.get(item["codigo"], 0)))
    return lista


def consultar_catalogo_oficial(
    *,
    codigo_nacional="",
    nbs="",
    codigo_indicador_operacao="",
    cst_ibs_cbs="",
    c_class_trib="",
    empresa=None,
):
    """Consulta CNAEs, LC 116, NBS, cIndOp, CST e cClassTrib com filtragem mútua oficial."""
    cod = _apenas_digitos(codigo_nacional)[:6]
    nbs_limpa = _apenas_digitos(nbs)[:9]
    indop_limpo = _apenas_digitos(codigo_indicador_operacao)[:6]
    cst_limpo = _apenas_digitos(cst_ibs_cbs)[:3]
    cclass_limpa = _apenas_digitos(c_class_trib)[:6]

    itens_validos, triplas, classificacoes_nfse, csts_nfse = _catalogo_base()

    codigos_lc116 = sorted(
        {
            t[0]
            for t in triplas
            if _bate(t[1], nbs_limpa, 9)
            and _bate(t[2], indop_limpo, 6)
            and (not cod or len(cod) >= 6 or t[0].startswith(cod))
        }
    )
    itens_lc116 = [itens_validos[c] for c in codigos_lc116]

    nbs_mapa = defaultdict(set)
    for t_cod, t_nbs, t_indop, _classes in triplas:
        if (
            _bate(t_cod, cod, 6)
            and _bate(t_indop, indop_limpo, 6)
            and (not nbs_limpa or len(nbs_limpa) >= 9 or t_nbs.startswith(nbs_limpa))
        ):
            nbs_mapa[t_nbs].add(t_indop)
    nbs_opcoes = [
        {
            "nbs": nbs_cod,
            "nbs_formatado": _formatar_nbs(nbs_cod),
            "indicadores": sorted(inds),
        }
        for nbs_cod, inds in sorted(nbs_mapa.items())
    ]

    indop_mapa = defaultdict(set)
    for t_cod, t_nbs, t_indop, t_classes in triplas:
        if (
            _bate(t_cod, cod, 6)
            and _bate(t_nbs, nbs_limpa, 9)
            and (not indop_limpo or len(indop_limpo) >= 6 or t_indop.startswith(indop_limpo))
        ):
            indop_mapa[t_indop].update(t_classes)
    indicadores = [
        {
            "codigo": indop_cod,
            "local_fornecimento": local_fornecimento.descricao(indop_cod),
            "classes_possiveis": sorted(classes),
        }
        for indop_cod, classes in sorted(indop_mapa.items())
    ]

    classes_sugeridas = set()
    if cod or nbs_limpa or indop_limpo:
        for t_cod, t_nbs, t_indop, t_classes in triplas:
            if (
                _bate(t_cod, cod, 6)
                and _bate(t_nbs, nbs_limpa, 9)
                and _bate(t_indop, indop_limpo, 6)
            ):
                classes_sugeridas.update(t_classes)
    csts_sugeridos = {codigo[:3] for codigo in classes_sugeridas}

    if cclass_limpa:
        csts_filtrados = sorted(
            {c["cst"] for c in classificacoes_nfse if _bate(c["codigo"], cclass_limpa, 6)}
        )
    else:
        csts_filtrados = list(csts_nfse)
    csts = [
        {"codigo": cst, "sugerido_no_anexo_viii": cst in csts_sugeridos} for cst in csts_filtrados
    ]
    csts.sort(key=lambda item: (not item["sugerido_no_anexo_viii"], item["codigo"]))

    classificacoes = []
    for item in classificacoes_nfse:
        if cst_limpo and not _bate(item["cst"], cst_limpo, 3):
            continue
        if (
            not cst_limpo
            and 0 < len(cclass_limpa) < 6
            and not item["codigo"].startswith(cclass_limpa)
        ):
            continue
        classificacoes.append(
            {
                **item,
                "sugerida_no_anexo_viii": (
                    item["codigo"] in classes_sugeridas if classes_sugeridas else False
                ),
            }
        )
    classificacoes.sort(key=lambda item: (not item["sugerida_no_anexo_viii"], item["codigo"]))

    return {
        "cnaes": _cnaes_ordenados(empresa),
        "itens_lc116": itens_lc116,
        "nbs_opcoes": nbs_opcoes,
        "indicadores": indicadores,
        "csts": csts,
        "classificacoes": classificacoes,
    }


def salvar_servico_oficial(instancia, *, empresa=None):
    """Valida nas tabelas oficiais, grava `ServicoOficial` e vincula à empresa."""
    instancia.full_clean()
    instancia.save()
    if empresa is not None:
        empresa.servicos_oficiais.add(instancia)
    return instancia


def alterar_ativo_servico_oficial(instancia, *, ativo):
    """Ativa ou desativa um serviço oficial sem revalidar códigos legados."""
    instancia.ativo = bool(ativo)
    instancia.save(update_fields=["ativo", "atualizado_em"])
    return instancia
