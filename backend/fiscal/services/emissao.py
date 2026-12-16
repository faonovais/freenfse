"""Emissão, reconciliação, consulta, cancelamento e DANFSe da NFS-e.

Princípios (nesta ordem):

1. **Nunca emitir duas vezes a mesma nota.** Depois de um envio sem resultado claro (timeout,
   5xx), a nota fica "incerta" e a única ação automática é *consultar* a Sefin. O reenvio só
   acontece por pedido explícito e, mesmo assim, a biblioteca consulta antes de enviar.
2. **O estado gravado manda.** Se o processo cair no meio, a situação da nota é recuperada do
   registro de emissões (`EmissaoDps`), que é confirmado antes de cada envio.
3. **A situação só muda por `nfse_estados.transicionar`**, e só depois de a Sefin confirmar
   (cancelamento e substituição mudam a nota apenas quando o evento aparece).
"""

import datetime as dt
import hashlib
import logging
from dataclasses import dataclass

from django.utils import timezone
from django_tenants.utils import schema_context
from lxml import etree

from core.models import Empresa, LogAuditoria
from core.services import auditoria, municipios
from fiscal import gateway, signals
from fiscal.models import (
    Certificado,
    EventoNfse,
    Nfse,
    ParametrosFiscais,
)
from fiscal.persistencia.fabrica import criar_persistencia
from fiscal.persistencia.modelos import EmissaoDps, EventoFiscal
from fiscal.services import aliquota_nota, local_prestacao, mensagens_sefin
from fiscal.services import bloqueios as servico_bloqueios
from fiscal.services import nfse as servico_nfse
from fiscal.services.certificado import abrir_em_memoria
from fiscal.services.nfse_estados import transicionar

logger = logging.getLogger(__name__)

NS = "{http://www.sped.fazenda.gov.br/nfse}"
EVENTOS_DE_CANCELAMENTO = {"101101", "105104", "305101"}
EVENTO_DE_SUBSTITUICAO = "105102"
ENVIANDO_PRESO_APOS = dt.timedelta(minutes=10)
# Sem nenhum rastro no registro de emissões, "enviando" costuma ser só fila (várias emissões da
# mesma empresa esperam a trava): só depois deste prazo a nota volta a rascunho.
ENVIANDO_SEM_RASTRO_APOS = dt.timedelta(minutes=30)
ESPERA_DA_TRAVA_NA_CONSULTA = 5.0
ESPERA_DA_TRAVA_NO_CANCELAMENTO = 15.0

S = Nfse.Situacao
E = EmissaoDps.Situacao


class ErroDeEmissao(Exception):
    """Operação recusada por algo que o usuário pode entender e corrigir; a mensagem é didática."""


class BloqueioDeEmissao(ErroDeEmissao):
    """A empresa não está pronta para emitir; `bloqueios` traz cada motivo e a tela para ajustar."""

    def __init__(self, bloqueios):
        """Guarda os bloqueios e junta as mensagens."""
        super().__init__(" ".join(b.mensagem for b in bloqueios))
        self.bloqueios = bloqueios


class CancelamentoRecusado(ErroDeEmissao):
    """A Sefin recusou o cancelamento; `erros` traz código, explicação e o que fazer."""

    def __init__(self, erros):
        """Guarda os erros já traduzidos."""
        super().__init__(mensagens_sefin.resumo(erros))
        self.erros = erros


class CancelamentoIncerto(ErroDeEmissao):
    """Não foi possível confirmar o cancelamento: a nota segue autorizada até a Sefin confirmar."""


@dataclass(frozen=True)
class ResumoDaReconciliacao:
    """Contagem do que a rotina periódica fez, para log e testes."""

    empresas: int = 0
    autorizadas: int = 0
    ainda_incertas: int = 0
    sem_resposta: int = 0
    soltas: int = 0
    substituicoes_confirmadas: int = 0


def opcoes_de_execucao():
    """Transporte, pausa e relógio das operações. Ponto de troca dos testes (Sefin simulada)."""
    return {"transporte": None, "pausa": None, "relogio": gateway.relogio_utc}


# -- contexto ----------------------------------------------------------------------------


def contexto_fiscal(empresa, *, nfse_id=None, espera_da_trava=None):
    """Contexto da empresa ativa: certificado aberto **só em memória** e persistência do schema."""
    parametros = ParametrosFiscais.obter()
    certificado = Certificado.objects.first()
    if certificado is None:
        raise BloqueioDeEmissao(servico_bloqueios.verificar_prontidao())
    try:
        a1 = abrir_em_memoria(certificado)
    except Exception:  # noqa: BLE001 - qualquer falha ao abrir vira mensagem; nada vaza
        raise ErroDeEmissao(
            "Não foi possível abrir o certificado digital. Envie-o novamente em Certificado A1."
        ) from None
    opcoes = opcoes_de_execucao()
    argumentos = {}
    if espera_da_trava is not None:
        argumentos["espera_da_trava"] = espera_da_trava
    return gateway.ContextoFiscal(
        cnpj=empresa.cnpj,
        ambiente_producao=parametros.ambiente == ParametrosFiscais.Ambiente.PRODUCAO,
        certificado=a1,
        persistencia=criar_persistencia(
            interessado=empresa.cnpj,
            nfse_id=nfse_id,
            relogio=opcoes["relogio"],
            pausa=opcoes["pausa"],
            **argumentos,
        ),
        transporte=opcoes["transporte"],
        pausa=opcoes["pausa"],
        relogio=opcoes["relogio"],
    )


# -- solicitar e executar ----------------------------------------------------------------


def solicitar_emissao(nfse, *, usuario, request=None, empresa=None):
    """Valida e coloca a nota em "enviando". O envio acontece na fila (`executar_emissao`).

    Conferências: empresa pronta (certificado, município, convênio), situação da nota, e — se
    a nota ainda vai receber um número novo — nenhuma outra nota da série com resultado
    pendente (numerar de novo por cima de uma nota incerta poderia duplicar a emissão).
    """
    pendencias = servico_bloqueios.verificar_prontidao()
    if pendencias:
        raise BloqueioDeEmissao(pendencias)
    if nfse.situacao not in (S.RASCUNHO, S.REJEITADA, S.INCERTA):
        raise ErroDeEmissao(
            f"Uma nota {nfse.get_situacao_display().lower()} não pode ser enviada de novo."
        )
    parametros = ParametrosFiscais.obter()
    if nfse.ambiente != parametros.ambiente:
        if nfse.id_dps:
            raise ErroDeEmissao(
                "O ambiente de emissão mudou desde a primeira tentativa desta nota. Crie uma "
                "nova nota no ambiente atual."
            )
        nfse.ambiente = parametros.ambiente
        nfse.save(update_fields=["ambiente", "atualizado_em"])
    if not nfse.id_dps:
        outras = EmissaoDps.objects.filter(
            serie=nfse.serie, situacao__in=[E.ENVIADA, E.INCERTA]
        ).exclude(nfse=nfse)
        if outras.exists():
            numeros = ", ".join(str(n) for n in outras.values_list("numero", flat=True))
            raise ErroDeEmissao(
                f"Há nota(s) da série {nfse.serie} sem resultado confirmado (DPS nº {numeros}). "
                "Aguarde a conferência com a Sefin antes de emitir outra: numerar por cima "
                "poderia duplicar uma nota."
            )
    bloqueio_de_aliquota = aliquota_nota.bloqueio_na_solicitacao(
        aliquota_nota.avaliar_da_nota(nfse, parametros, aliquota_nota.convenio_gravado(parametros)),
        parametros,
    )
    if bloqueio_de_aliquota:
        raise ErroDeEmissao(bloqueio_de_aliquota)
    _grupo, _na_dps, erros_ibs_cbs, _avisos = servico_nfse.avaliar_ibs_cbs_da_nota(nfse, parametros)
    if erros_ibs_cbs:
        raise ErroDeEmissao(" ".join(erros_ibs_cbs.values()))
    transicionar(nfse, S.ENVIANDO, motivo="Emissão solicitada", usuario=usuario)
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_EMISSAO_SOLICITADA,
        request=request,
        usuario=usuario,
        empresa=empresa,
        alvo=f"nfse:{nfse.pk}",
        detalhes={"serie": nfse.serie, "ambiente": nfse.ambiente},
    )
    return nfse


def executar_emissao(empresa, nfse_id):
    """Corpo da tarefa de emissão (já no schema da empresa). Idempotente.

    Reentregar a tarefa não reenvia nada: se a nota não está "enviando", não há o que fazer; se
    a nota já tem DPS no registro, a mesma DPS é reaproveitada e a biblioteca consulta a Sefin
    antes de qualquer novo envio. `TravaOcupadaErro` sobe para a tarefa reagendar.
    """
    nfse = Nfse.objects.get(pk=nfse_id)
    if nfse.situacao != S.ENVIANDO:
        return nfse.situacao
    parametros = ParametrosFiscais.obter()
    if nfse.ambiente != parametros.ambiente:
        return _voltar_ao_rascunho(
            nfse, "O ambiente de emissão foi alterado enquanto a nota esperava. Envie de novo."
        )
    try:
        contexto = contexto_fiscal(empresa, nfse_id=nfse.pk)
    except ErroDeEmissao as erro:
        return _voltar_ao_rascunho(nfse, str(erro))

    # pAliq depende do convênio do município de incidência na competência: confere de novo agora,
    # com o certificado aberto, antes de enviar. Se não dá para decidir, nada vai à Sefin.
    try:
        avaliacao = aliquota_nota.avaliar_da_nota(
            nfse, parametros, aliquota_nota.convenio_com_consulta(parametros, contexto)
        )
        if avaliacao.bloqueio:
            return _voltar_ao_rascunho(nfse, avaliacao.bloqueio)
        nfse.complementos = {**(nfse.complementos or {}), "aliquota_issqn": avaliacao.para_dict()}
        nfse.save(update_fields=["complementos", "atualizado_em"])

        ibs_cbs, _na_dps, erros_ibs_cbs, _avisos = servico_nfse.avaliar_ibs_cbs_da_nota(
            nfse, parametros
        )
        if erros_ibs_cbs:
            return _voltar_ao_rascunho(nfse, " ".join(erros_ibs_cbs.values()))

        existente = EmissaoDps.objects.filter(nfse=nfse).order_by("-id").first()
        dados = servico_nfse.dados_da_dps(
            nfse,
            empresa=empresa,
            parametros=parametros,
            numero=existente.numero if existente else None,
            aliquota_issqn=avaliacao.para_dict(),
            ibs_cbs=ibs_cbs,
        )
        resultado = gateway.emitir(contexto, dados)
        return aplicar_resultado(empresa, nfse, resultado, contexto)
    except gateway.TravaOcupadaErro:
        raise
    except Exception as erro:
        logger.exception("Falha inesperada na emissão da nota %s", nfse.pk)
        nfse.refresh_from_db()
        if nfse.situacao != S.ENVIANDO:
            return nfse.situacao
        registro = EmissaoDps.objects.filter(nfse=nfse).order_by("-id").first()
        if registro is None or registro.situacao == E.PENDENTE:
            mensagem = str(erro) or (
                "Não foi possível concluir o envio e nada chegou à Sefin. Envie de novo."
            )
            return _voltar_ao_rascunho(nfse, mensagem)
        leiaute = gateway.leiaute_em_vigor(contexto.ambiente_producao, contexto.relogio)
        return _resolver_pelo_registro(empresa, nfse, leiaute, contexto)


def _voltar_ao_rascunho(nfse, mensagem):
    transicionar(nfse, S.RASCUNHO, motivo="Nada foi enviado à Sefin", mensagem=mensagem)
    return S.RASCUNHO


# -- aplicar o desfecho ------------------------------------------------------------------


def _dados_do_registro(id_dps):
    registro = EmissaoDps.objects.filter(id_dps=id_dps).first() if id_dps else None
    return {} if registro is None else {"numero_dps": registro.numero, "serie": registro.serie}


def aplicar_resultado(empresa, nfse, resultado, contexto):
    """Grava no `Nfse` o desfecho da tentativa (autorizada, rejeitada, incerta…)."""
    if nfse.situacao != S.ENVIANDO:
        return nfse.situacao
    if resultado.estado == gateway.ESTADO_AUTORIZADA:
        return _autorizar(empresa, nfse, resultado, contexto)
    if resultado.estado == gateway.ESTADO_REJEITADA:
        erros = [
            mensagens_sefin.explicar(e["codigo"], e["descricao"], e["complemento"])
            for e in resultado.erros
        ]
        return _rejeitar(empresa, nfse, resultado.id_dps, erros, resultado.leiaute)
    if resultado.estado == gateway.ESTADO_INCERTA:
        return _marcar_incerta(empresa, nfse, resultado.id_dps, resultado.leiaute)
    if resultado.estado == gateway.ESTADO_NAO_ENVIADA:
        return _voltar_ao_rascunho(nfse, resultado.mensagem or "A nota não pôde ser montada.")
    return _resolver_pelo_registro(empresa, nfse, resultado.leiaute, contexto)


def _autorizar(empresa, nfse, resultado, contexto):
    raiz = etree.fromstring(resultado.xml_nfse)
    numero_nfse = (raiz.findtext(f".//{NS}nNFSe") or "").strip()
    processada = raiz.findtext(f".//{NS}dhProc")
    try:
        emitida_em = dt.datetime.fromisoformat(processada) if processada else timezone.now()
    except ValueError:
        emitida_em = timezone.now()
    transicionar(
        nfse,
        S.AUTORIZADA,
        motivo="Autorizada pela Sefin",
        id_dps=resultado.id_dps,
        chave=resultado.chave,
        numero_nfse=numero_nfse,
        emitida_em=emitida_em,
        xml_dps=resultado.xml_dps,
        xml_nfse=resultado.xml_nfse,
        hash_xml_nfse=hashlib.sha256(resultado.xml_nfse).hexdigest(),
        leiaute=resultado.leiaute,
        erros=[],
        mensagem="",
        **_dados_do_registro(resultado.id_dps),
    )
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_AUTORIZADA,
        usuario=nfse.criado_por,
        empresa=empresa,
        alvo=f"nfse:{nfse.pk}",
        detalhes={"chave": resultado.chave, "leiaute": resultado.leiaute},
    )
    signals.avisar(signals.nfse_autorizada, nfse=nfse)
    if nfse.substitui_id:
        _confirmar_substituicao(empresa, nfse.substitui, contexto)
    return S.AUTORIZADA


def _rejeitar(empresa, nfse, id_dps, erros, leiaute):
    transicionar(
        nfse,
        S.REJEITADA,
        motivo="Rejeitada pela Sefin",
        id_dps=id_dps or nfse.id_dps,
        erros=erros,
        mensagem=mensagens_sefin.resumo(erros),
        leiaute=leiaute,
        **_dados_do_registro(id_dps),
    )
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_REJEITADA,
        usuario=nfse.criado_por,
        empresa=empresa,
        alvo=f"nfse:{nfse.pk}",
        detalhes={"codigos": [e["codigo"] for e in erros]},
    )
    return S.REJEITADA


def _marcar_incerta(empresa, nfse, id_dps, leiaute):
    transicionar(
        nfse,
        S.INCERTA,
        motivo="Resultado incerto",
        id_dps=id_dps or nfse.id_dps,
        leiaute=leiaute,
        mensagem=(
            "A Sefin não confirmou se recebeu esta nota (falha de comunicação). O sistema "
            "consulta a Sefin automaticamente e não envia de novo antes de confirmar. Não "
            "emita esta nota outra vez por conta própria."
        ),
        **_dados_do_registro(id_dps),
    )
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_INCERTA,
        usuario=nfse.criado_por,
        empresa=empresa,
        alvo=f"nfse:{nfse.pk}",
        detalhes={"id_dps": id_dps},
    )
    return S.INCERTA


def _resolver_pelo_registro(empresa, nfse, leiaute, contexto):
    """Falha sem desfecho claro: o registro de emissões (confirmado antes do envio) decide."""
    registro = EmissaoDps.objects.filter(nfse=nfse).order_by("-id").first()
    if registro is None or registro.situacao == E.PENDENTE:
        return _voltar_ao_rascunho(
            nfse, "Não foi possível concluir o envio e nada chegou à Sefin. Envie de novo."
        )
    if registro.situacao in (E.ENVIADA, E.INCERTA):
        return _marcar_incerta(empresa, nfse, registro.id_dps, leiaute)
    if registro.situacao == E.REJEITADA:
        erros = [
            mensagens_sefin.explicar(e.get("codigo"), e.get("descricao"), e.get("complemento"))
            for e in registro.erros or []
        ]
        return _rejeitar(empresa, nfse, registro.id_dps, erros, leiaute)
    resultado = gateway.reconciliar(contexto, registro.id_dps)
    if resultado.estado == gateway.ESTADO_AUTORIZADA:
        return _autorizar(empresa, nfse, resultado, contexto)
    return _marcar_incerta(empresa, nfse, registro.id_dps, leiaute)


# -- reconciliação -----------------------------------------------------------------------


def reconciliar_nota(empresa, nfse, *, espera_da_trava=ESPERA_DA_TRAVA_NA_CONSULTA):
    """Consulte a Sefin sobre uma nota incerta (ou presa em "enviando"); nunca reenvia.

    Devolve a situação resultante. `TravaOcupadaErro` se há outra operação em andamento.
    """
    if not nfse.id_dps:
        return nfse.situacao
    contexto = contexto_fiscal(empresa, nfse_id=nfse.pk, espera_da_trava=espera_da_trava)
    resultado = gateway.reconciliar(contexto, nfse.id_dps)
    if nfse.situacao == S.INCERTA:
        if resultado.estado != gateway.ESTADO_AUTORIZADA:
            return nfse.situacao
        transicionar(nfse, S.ENVIANDO, motivo="Conferência encontrou a nota na Sefin")
    if nfse.situacao != S.ENVIANDO:
        return nfse.situacao
    if resultado.estado == gateway.ESTADO_AUTORIZADA:
        return _autorizar(empresa, nfse, resultado, contexto)
    if resultado.estado == gateway.ESTADO_INCERTA:
        return _marcar_incerta(empresa, nfse, nfse.id_dps, resultado.leiaute)
    return nfse.situacao


def reconciliar_pendentes(agora=None, *, espera_da_trava=ESPERA_DA_TRAVA_NA_CONSULTA):
    """Rotina periódica: confere as notas incertas e presas de todas as empresas ativas.

    Só consulta a Sefin; nada é reenviado. Notas "enviando" há mais de 10 minutos são notas cujo
    processo caiu: o registro de emissões diz o que houve. Também confirma substituições cuja
    nova nota já foi autorizada mas o evento ainda não foi visto.
    """
    agora = agora or timezone.now()
    totais = {"empresas": 0, "autorizadas": 0, "ainda_incertas": 0, "sem_resposta": 0, "soltas": 0}
    substituicoes = 0
    for empresa in Empresa.objects.filter(ativo=True):
        with schema_context(empresa.schema_name):
            if not Certificado.objects.exists():
                _reconciliar_eventos_locais()
                continue
            totais["empresas"] += 1
            for nfse in _pendentes(agora):
                try:
                    antes = nfse.situacao
                    depois = _conferir(empresa, nfse, espera_da_trava, agora)
                except gateway.TravaOcupadaErro:
                    continue  # outra operação em andamento; a próxima rodada tenta de novo
                except Exception:
                    logger.exception("Falha ao reconciliar a nota %s", nfse.pk)
                    totais["sem_resposta"] += 1
                    continue
                if depois == S.AUTORIZADA:
                    totais["autorizadas"] += 1
                elif depois == S.INCERTA:
                    totais["ainda_incertas"] += 1
                elif depois == S.RASCUNHO and antes == S.ENVIANDO:
                    totais["soltas"] += 1
            substituicoes += _confirmar_substituicoes_pendentes(empresa, espera_da_trava)
            _reconciliar_eventos_locais()
    return ResumoDaReconciliacao(substituicoes_confirmadas=substituicoes, **totais)


def _pendentes(agora):
    incertas = list(Nfse.objects.filter(situacao=S.INCERTA))
    presas = list(
        Nfse.objects.filter(situacao=S.ENVIANDO, atualizado_em__lt=agora - ENVIANDO_PRESO_APOS)
    )
    return [*incertas, *presas]


def _conferir(empresa, nfse, espera_da_trava, agora):
    if nfse.situacao != S.ENVIANDO:
        return reconciliar_nota(empresa, nfse, espera_da_trava=espera_da_trava)
    registro = EmissaoDps.objects.filter(nfse=nfse).order_by("-id").first()
    sem_rastro = registro is None or registro.situacao == E.PENDENTE
    if sem_rastro and agora - nfse.atualizado_em < ENVIANDO_SEM_RASTRO_APOS:
        return nfse.situacao  # provavelmente só esperando a vez na fila
    # Presa em "enviando": o registro de emissões diz o que houve e, se a Sefin pode ter
    # processado a DPS, a conferência acontece já nesta rodada (sem reenviar nada).
    contexto = contexto_fiscal(empresa, nfse_id=nfse.pk, espera_da_trava=espera_da_trava)
    leiaute = gateway.leiaute_em_vigor(contexto.ambiente_producao, contexto.relogio)
    situacao = _resolver_pelo_registro(empresa, nfse, leiaute, contexto)
    if situacao != S.INCERTA:
        return situacao
    nfse.refresh_from_db()
    return reconciliar_nota(empresa, nfse, espera_da_trava=espera_da_trava)


def _registrar_substituicao_auditada(empresa, original):
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_SUBSTITUIDA,
        usuario=original.criado_por,
        empresa=empresa,
        alvo=f"nfse:{original.pk}",
        detalhes={"chave": original.chave},
    )


def _confirmar_substituicoes_pendentes(empresa, espera_da_trava):
    confirmadas = 0
    originais = Nfse.objects.filter(
        situacao=S.AUTORIZADA, substitutas__situacao=S.AUTORIZADA
    ).distinct()
    for original in originais:
        try:
            contexto = contexto_fiscal(empresa, espera_da_trava=espera_da_trava)
            sincronizar_eventos(contexto, original)
        except Exception:
            logger.exception("Falha ao confirmar a substituição da nota %s", original.pk)
            sincronizar_eventos_locais(original)
        original.refresh_from_db()
        if original.situacao == S.SUBSTITUIDA:
            _registrar_substituicao_auditada(empresa, original)
            confirmadas += 1
    return confirmadas


def _reconciliar_eventos_locais():
    encerradores = EVENTOS_DE_CANCELAMENTO | {EVENTO_DE_SUBSTITUICAO}
    chaves = set(
        EventoFiscal.objects.filter(modelo="nfse", tipo_evento__in=encerradores).values_list(
            "chave", flat=True
        )
    )
    pks = set(
        Nfse.objects.filter(situacao=S.AUTORIZADA, chave__in=chaves).values_list("pk", flat=True)
    ) | set(
        Nfse.objects.filter(
            situacao=S.AUTORIZADA, eventos__tipo_evento__in=encerradores
        ).values_list("pk", flat=True)
    )
    for nfse in Nfse.objects.filter(pk__in=pks):
        sincronizar_eventos_locais(nfse)


# -- eventos, consulta e substituição ----------------------------------------------------


def _data_do_evento_guardado(origem):
    resumo = origem.resumo if isinstance(origem.resumo, dict) else {}
    bruto = resumo.get("data_evento")
    if isinstance(bruto, dt.datetime):
        return bruto
    if isinstance(bruto, str) and bruto:
        try:
            return dt.datetime.fromisoformat(bruto)
        except ValueError:
            pass
    return origem.criado_em


def _aplicar_eventos_no_estado(nfse, tipos, novos):
    if nfse.situacao == S.AUTORIZADA:
        if tipos & EVENTOS_DE_CANCELAMENTO:
            transicionar(nfse, S.CANCELADA, motivo="Cancelamento confirmado pela Sefin")
        elif EVENTO_DE_SUBSTITUICAO in tipos:
            transicionar(nfse, S.SUBSTITUIDA, motivo="Substituição confirmada pela Sefin")
    for registro in novos:  # só depois de a situação da nota refletir o evento
        signals.avisar(signals.nfse_evento_confirmado, nfse=nfse, evento=registro)


def _sincronizar_apenas_locais(nfse):
    if not nfse.chave:
        return [], set()
    guardados = EventoFiscal.objects.filter(modelo="nfse", chave=nfse.chave)
    novos = []
    tipos = set(nfse.eventos.values_list("tipo_evento", flat=True))
    for origem in guardados:
        tipos.add(origem.tipo_evento)
        resumo = origem.resumo if isinstance(origem.resumo, dict) else {}
        registro, novo = EventoNfse.objects.get_or_create(
            nfse=nfse,
            tipo_evento=origem.tipo_evento,
            identificador=origem.identificador,
            defaults={
                "descricao": (resumo.get("descricao") or "")[:255],
                "registrado_em": _data_do_evento_guardado(origem),
                "xml": bytes(origem.xml) if origem.xml else None,
                "hash_xml": origem.sha256 or "",
            },
        )
        if novo:
            novos.append(registro)
    return novos, tipos


def sincronizar_eventos_locais(nfse):
    """Reflete na nota os eventos fiscais já confirmados e gravados localmente."""
    novos, tipos = _sincronizar_apenas_locais(nfse)
    _aplicar_eventos_no_estado(nfse, tipos, novos)
    return nfse


def sincronizar_eventos(contexto, nfse):
    """Traz os eventos da nota da Sefin e sincroniza também os já gravados localmente."""
    novos = []
    tipos = set()
    try:
        eventos = gateway.listar_eventos(contexto, nfse.chave)
        guardados = {
            (e.tipo_evento, e.identificador): e
            for e in EventoFiscal.objects.filter(modelo="nfse", chave=nfse.chave)
        }
        for evento in eventos:
            origem = guardados.get((evento["tipo_evento"], evento["identificador"]))
            registro, novo = EventoNfse.objects.get_or_create(
                nfse=nfse,
                tipo_evento=evento["tipo_evento"],
                identificador=evento["identificador"],
                defaults={
                    "descricao": evento["descricao"][:255],
                    "registrado_em": evento["data_evento"],
                    "xml": bytes(origem.xml) if origem else None,
                    "hash_xml": origem.sha256 if origem else "",
                },
            )
            if novo:
                novos.append(registro)
        tipos.update(e["tipo_evento"] for e in eventos)
    finally:
        novos_locais, tipos_locais = _sincronizar_apenas_locais(nfse)
        novos.extend(novos_locais)
        tipos.update(tipos_locais)
        _aplicar_eventos_no_estado(nfse, tipos, novos)
    return nfse


def _confirmar_substituicao(empresa, original, contexto):
    """Depois da nota nova, confere se a Sefin registrou a substituição da original."""
    try:
        sincronizar_eventos(contexto, original)
    except gateway.ErroDeConsultaFiscal, gateway.RejeicaoDeEventoErro, gateway.TravaOcupadaErro:
        sincronizar_eventos_locais(original)
    original.refresh_from_db()
    if original.situacao == S.SUBSTITUIDA:
        _registrar_substituicao_auditada(empresa, original)
    else:
        logger.warning("Substituição da nota %s ainda não confirmada.", original.pk)


def consultar(empresa, nfse):
    """Atualiza a nota com o que a Sefin tem (XML e eventos). Exige uma chave."""
    if not nfse.chave:
        raise ErroDeEmissao("Esta nota ainda não foi autorizada: não há o que consultar na Sefin.")
    contexto = contexto_fiscal(
        empresa, nfse_id=nfse.pk, espera_da_trava=ESPERA_DA_TRAVA_NA_CONSULTA
    )
    try:
        gateway.consultar_nota(contexto, nfse.chave)
        sincronizar_eventos(contexto, nfse)
    except gateway.ErroDeConsultaFiscal as erro:
        raise ErroDeEmissao(str(erro)) from None
    except gateway.RejeicaoDeEventoErro as erro:
        raise ErroDeEmissao(
            mensagens_sefin.resumo(
                [
                    mensagens_sefin.explicar(e["codigo"], e["descricao"], e["complemento"])
                    for e in erro.erros
                ]
            )
        ) from None
    nfse.refresh_from_db()
    return nfse


# -- cancelamento ------------------------------------------------------------------------


def cancelar(empresa, nfse, *, codigo_motivo, justificativa, usuario, request=None):
    """Pede o cancelamento à Sefin. A nota só vira "cancelada" depois do evento confirmado."""
    if nfse.situacao != S.AUTORIZADA:
        raise ErroDeEmissao(
            "Só é possível cancelar uma nota autorizada. "
            f"Esta está {nfse.get_situacao_display().lower()}."
        )
    if int(codigo_motivo or 0) not in gateway.MOTIVOS_DE_CANCELAMENTO:
        raise servico_nfse.ErroDeNota({"codigo_motivo": "Escolha o motivo do cancelamento."})
    justificativa = (justificativa or "").strip()
    if not 15 <= len(justificativa) <= 255:
        raise servico_nfse.ErroDeNota(
            {"justificativa": "Explique o motivo do cancelamento em 15 a 255 caracteres."}
        )
    contexto = contexto_fiscal(empresa, espera_da_trava=ESPERA_DA_TRAVA_NO_CANCELAMENTO)
    alvo = f"nfse:{nfse.pk}"
    try:
        gateway.cancelar(contexto, nfse.chave, int(codigo_motivo), justificativa)
    except gateway.TravaOcupadaErro:
        raise ErroDeEmissao(
            "Há outra operação fiscal em andamento nesta empresa. Tente de novo em instantes."
        ) from None
    except gateway.DadosInvalidosErro as erro:
        sincronizar_eventos_locais(nfse)
        nfse.refresh_from_db()
        if nfse.situacao == S.CANCELADA:
            auditoria.registrar(
                LogAuditoria.Acao.NFSE_CANCELADA,
                request=request,
                usuario=usuario,
                empresa=empresa,
                alvo=alvo,
                detalhes={"chave": nfse.chave, "motivo": int(codigo_motivo)},
            )
            return nfse
        if nfse.situacao != S.AUTORIZADA:
            raise ErroDeEmissao(
                "Só é possível cancelar uma nota autorizada. "
                f"Esta está {nfse.get_situacao_display().lower()}."
            ) from None
        raise servico_nfse.ErroDeNota({"justificativa": str(erro)}) from None
    except gateway.RejeicaoDeEventoErro as recusa:
        erros = [
            mensagens_sefin.explicar(e["codigo"], e["descricao"], e["complemento"])
            for e in recusa.erros
        ]
        auditoria.registrar(
            LogAuditoria.Acao.NFSE_CANCELAMENTO_RECUSADO,
            request=request,
            usuario=usuario,
            empresa=empresa,
            alvo=alvo,
            detalhes={"codigos": [e["codigo"] for e in erros]},
        )
        if any(e["codigo"] == "E0840" for e in erros):
            try:
                sincronizar_eventos(contexto, nfse)  # já estava cancelada na Sefin
            except (
                gateway.ErroDeConsultaFiscal,
                gateway.RejeicaoDeEventoErro,
                gateway.TravaOcupadaErro,
            ):
                logger.warning(
                    "Falha ao consultar eventos da nota %s após E0840; usando eventos locais.",
                    nfse.pk,
                )
        raise CancelamentoRecusado(erros) from None
    except gateway.OperacaoIncertaErro:
        auditoria.registrar(
            LogAuditoria.Acao.NFSE_CANCELAMENTO_RECUSADO,
            request=request,
            usuario=usuario,
            empresa=empresa,
            alvo=alvo,
            detalhes={"incerto": True},
        )
        raise CancelamentoIncerto(
            "Não foi possível confirmar o cancelamento com a Sefin. A nota continua autorizada "
            "aqui até a confirmação. Consulte a nota em alguns minutos antes de tentar de novo."
        ) from None

    try:
        sincronizar_eventos(contexto, nfse)
    except (
        gateway.ErroDeConsultaFiscal,
        gateway.RejeicaoDeEventoErro,
        gateway.TravaOcupadaErro,
    ):
        logger.warning(
            "Falha ao listar eventos da nota %s após cancelamento; usando evento local.",
            nfse.pk,
        )
    nfse.refresh_from_db()
    if nfse.situacao != S.CANCELADA:
        raise CancelamentoIncerto(
            "A Sefin respondeu, mas o evento de cancelamento ainda não apareceu. A nota "
            "continua autorizada aqui. Consulte a nota em alguns minutos."
        )
    auditoria.registrar(
        LogAuditoria.Acao.NFSE_CANCELADA,
        request=request,
        usuario=usuario,
        empresa=empresa,
        alvo=alvo,
        detalhes={"chave": nfse.chave, "motivo": int(codigo_motivo)},
    )
    return nfse


# -- DANFSe ------------------------------------------------------------------------------


def gerar_danfse(empresa, nfse):
    """PDF do DANFSe, gerado na hora (não é guardado). Cancelada/substituída leva marca d'água."""
    if nfse.situacao not in (S.AUTORIZADA, S.CANCELADA, S.SUBSTITUIDA):
        raise ErroDeEmissao("O DANFSe só existe para nota autorizada, cancelada ou substituída.")
    contexto = contexto_fiscal(
        empresa, nfse_id=nfse.pk, espera_da_trava=ESPERA_DA_TRAVA_NA_CONSULTA
    )
    if nfse.situacao == S.AUTORIZADA:
        sincronizar_eventos_locais(nfse)
    elif not EventoFiscal.objects.filter(modelo="nfse", chave=nfse.chave).exists():
        sincronizar_eventos(contexto, nfse)  # a marca d'água depende dos eventos guardados
    try:
        return gateway.gerar_danfse(contexto, nfse.chave)
    except gateway.DadosInvalidosErro as erro:
        raise ErroDeEmissao(str(erro)) from None


def _nome_municipio(codigo):
    if not codigo:
        return ""
    municipio = municipios.obter(codigo)
    return f"{municipio.nome} / {municipio.uf}" if municipio else str(codigo)


def _nome_municipio_pessoa(pessoa):
    if not pessoa:
        return ""
    if pessoa.get("codigo_municipio"):
        return _nome_municipio(pessoa["codigo_municipio"])
    partes = [pessoa.get("cidade"), pessoa.get("estado")]
    return " / ".join(p for p in partes if p) or pessoa.get("pais") or ""


def _cep_formatado(cep):
    digitos = "".join(c for c in (cep or "") if c.isdigit())
    return f"{digitos[:5]}-{digitos[5:]}" if len(digitos) == 8 else digitos


def _endereco_empresa(empresa):
    partes = [
        getattr(empresa, "logradouro", ""),
        getattr(empresa, "numero", ""),
        getattr(empresa, "complemento", ""),
        getattr(empresa, "bairro", ""),
    ]
    return ", ".join(str(p).strip() for p in partes if p)


def gerar_danfse_rascunho(empresa, *, nfse=None, preparo=None, comprimir=True):
    """Gera o PDF do DANFSe para prévia ou rascunho com marca d'água, sem chamar a Sefin."""
    if (nfse is None) == (preparo is None):
        raise ValueError("Informe exatamente `nfse` ou `preparo`.")
    parametros = ParametrosFiscais.obter()
    if nfse is not None:
        if nfse.situacao not in (S.RASCUNHO, S.REJEITADA):
            raise ErroDeEmissao(
                "O DANFSe de rascunho só existe para nota em rascunho ou rejeitada."
            )
        complementos = nfse.complementos or {}
        tomador = nfse.tomador
        servico = nfse.servico
        totais = nfse.totais
        competencia = nfse.competencia.isoformat()
        serie = nfse.serie
        numero_dps = nfse.numero_dps
        ambiente = nfse.ambiente
        codigo_prestacao = local_prestacao.da_nota(nfse, parametros)[0]
        aliquota_issqn = aliquota_nota.avaliar_da_nota(
            nfse, parametros, aliquota_nota.convenio_gravado(parametros)
        ).para_dict()
        ibs_cbs = servico_nfse.avaliar_ibs_cbs_da_nota(nfse, parametros)[0]
        chave_substituida = nfse.substitui.chave if nfse.substitui_id else None
    else:
        complementos = preparo.complementos or {}
        tomador = preparo.tomador
        servico = preparo.servico
        totais = preparo.totais
        competencia = preparo.competencia.isoformat()
        serie = parametros.serie_dps
        numero_dps = None
        ambiente = parametros.ambiente
        codigo_prestacao = (complementos.get("local_prestacao") or {}).get(
            "codigo"
        ) or parametros.codigo_municipio_emissor
        aliquota_issqn = preparo.aliquota_issqn or complementos.get("aliquota_issqn") or {}
        ibs_cbs = complementos.get("ibs_cbs")
        chave_substituida = None

    destinatario = (
        ((complementos.get("destinatario") or {}).get("dados") or None)
        if ibs_cbs and ibs_cbs.get("indicador_destinatario") == 1
        else None
    )
    codigo_incidencia = (
        aliquota_issqn.get("municipio_incidencia")
        or codigo_prestacao
        or parametros.codigo_municipio_emissor
    )
    return gateway.gerar_danfse_rascunho(
        {
            "ambiente_producao": ambiente == ParametrosFiscais.Ambiente.PRODUCAO,
            "competencia": competencia,
            "serie": serie,
            "numero_dps": numero_dps,
            "municipio_emissor": _nome_municipio(parametros.codigo_municipio_emissor),
            "municipio_tomador": _nome_municipio_pessoa(tomador),
            "municipio_destinatario": _nome_municipio_pessoa(destinatario),
            "municipio_prestacao": _nome_municipio(codigo_prestacao),
            "municipio_incidencia": _nome_municipio(codigo_incidencia),
            "codigo_municipio_incidencia": codigo_incidencia or "",
            "prestador": {
                "nome": empresa.razao_social,
                "cnpj": empresa.cnpj,
                "inscricao_municipal": getattr(empresa, "inscricao_municipal", "") or "",
                "telefone": getattr(empresa, "telefone", "") or "",
                "endereco": _endereco_empresa(empresa),
                "codigo_municipio": " / ".join(
                    p
                    for p in (
                        parametros.codigo_municipio_emissor,
                        _cep_formatado(getattr(empresa, "cep", "")),
                    )
                    if p
                ),
                "opcao_simples": parametros.opcao_simples,
                "regime_apuracao_simples": parametros.regime_apuracao_simples,
                "regime_especial": parametros.regime_especial,
            },
            "tomador": tomador,
            "destinatario": destinatario,
            "servico": servico,
            "totais": totais,
            "ibs_cbs": ibs_cbs,
            "aliquota_issqn": aliquota_issqn,
            "informacoes_complementares": complementos.get("informacoes_complementares", ""),
            "percentual_total_tributos_simples": complementos.get(
                "percentual_total_tributos_simples"
            ),
            "chave_substituida": chave_substituida,
        },
        comprimir=comprimir,
    )
