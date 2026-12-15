"""Entrada e saída da API de agendamentos: modelos de NFS-e, agendamentos, execuções, rascunhos."""

from rest_framework import serializers

from agendamentos.models import Agendamento, ExecucaoAgendamento, ModeloNfse
from agendamentos.services import modelos
from cadastros.models import Pessoa, Servico
from fiscal.models import ParametrosFiscais
from fiscal.services import local_prestacao
from fiscal.services import nfse as servico_nfse
from fiscal.services.nfse import CAMPOS_DE_VALORES

CAMPOS_DE_EMAIL = (
    "email_envio_automatico",
    "email_avisar_cancelamento",
    "email_anexar_pdf",
    "email_anexar_xml",
    "email_assunto_modelo",
    "email_corpo_modelo",
    "email_copias_fixas",
)


CAMPOS_DE_IBS_CBS = (
    "ibs_cbs_indicador_operacao",
    "ibs_cbs_indicador_destinatario",
)


class ModeloEntrada(serializers.Serializer):
    """Corpo de criação/alteração do modelo. Campos ausentes ficam como estão (PATCH)."""

    nome = serializers.CharField(max_length=120, required=False, allow_blank=True)
    ativo = serializers.BooleanField(required=False)
    tomador = serializers.IntegerField(required=False, allow_null=True)
    servico = serializers.IntegerField(required=False, allow_null=True)
    valores = serializers.DictField(required=False)
    informacoes_complementares = serializers.CharField(required=False, allow_blank=True)
    discriminacao_servico = serializers.CharField(required=False, allow_blank=True)
    percentual_total_tributos_simples = serializers.CharField(
        required=False, allow_null=True, allow_blank=True
    )
    competencia_padrao = serializers.ChoiceField(
        choices=ModeloNfse.Competencia.choices, required=False
    )
    # IBS/CBS do modelo: ajuste de exceção do cIndOp e do indDest; vazio ou nulo = herda do
    # serviço / da empresa ("voltar a herdar"); ADR 0010.
    ibs_cbs_indicador_operacao = serializers.CharField(
        max_length=12, required=False, allow_blank=True
    )
    ibs_cbs_indicador_destinatario = serializers.ChoiceField(
        choices=[0, 1], required=False, allow_null=True
    )
    # Município da prestação (código IBGE): vazio = herda o padrão (o município do emissor).
    codigo_municipio_prestacao = serializers.CharField(
        max_length=9, required=False, allow_blank=True, allow_null=True
    )
    # Destinatário (id de uma pessoa): usado quando o destinatário é outra pessoa (indDest = 1);
    # nulo = o modelo não define, e cada nota escolhe.
    destinatario = serializers.IntegerField(required=False, allow_null=True)
    email_envio_automatico = serializers.BooleanField(required=False, allow_null=True)
    email_avisar_cancelamento = serializers.BooleanField(required=False, allow_null=True)
    email_anexar_pdf = serializers.BooleanField(required=False, allow_null=True)
    email_anexar_xml = serializers.BooleanField(required=False, allow_null=True)
    email_assunto_modelo = serializers.CharField(max_length=200, required=False, allow_blank=True)
    email_corpo_modelo = serializers.CharField(required=False, allow_blank=True)
    email_copias_fixas = serializers.ListField(
        child=serializers.CharField(), required=False, allow_null=True
    )


def aplicar_modelo(modelo, dados):
    """Copia `dados` (validados) para o modelo e devolve `{campo: erro}` de referências."""
    erros = {}
    for campo in ("nome", "ativo", "competencia_padrao", *CAMPOS_DE_EMAIL, *CAMPOS_DE_IBS_CBS):
        if campo in dados:
            valor = dados[campo]
            if campo == "ibs_cbs_indicador_operacao":  # só os dígitos; vazio = herda
                valor = "".join(c for c in valor if c.isdigit())
            setattr(modelo, campo, valor.strip() if campo == "nome" else valor)
    if "codigo_municipio_prestacao" in dados:  # só os dígitos; vazio = herda o padrão
        modelo.codigo_municipio_prestacao = (
            local_prestacao.normalizar(dados["codigo_municipio_prestacao"]) or ""
        )
    for campo, classe, rotulo in (
        ("tomador", Pessoa, "Tomador"),
        ("servico", Servico, "Serviço"),
        ("destinatario", Pessoa, "Destinatário"),
    ):
        if campo in dados:
            objeto = classe.objects.filter(pk=dados[campo]).first() if dados[campo] else None
            if dados[campo] and objeto is None:
                erros[campo] = f"{rotulo} não encontrado."
            setattr(modelo, campo, objeto)
    if modelo.servico_id and not local_prestacao.permite_municipio_prestacao(
        modelo.servico.codigo_tributacao_nacional
    ):
        modelo.codigo_municipio_prestacao = ""
    if "valores" in dados:
        modelo.valores = {
            campo: (
                None if dados["valores"].get(campo) in (None, "") else str(dados["valores"][campo])
            )
            for campo in CAMPOS_DE_VALORES
            if campo in dados["valores"]
        }
    complementos = dict(modelo.complementos or {})
    for campo in (
        "informacoes_complementares",
        "discriminacao_servico",
        "percentual_total_tributos_simples",
    ):
        if campo in dados:
            complementos[campo] = dados[campo]
    modelo.complementos = complementos
    return erros


def ibs_cbs_da_empresa():
    """O padrão de IBS/CBS da empresa **de agora**: só o destinatário (o cIndOp é do serviço)."""
    parametros = ParametrosFiscais.obter()
    return {"indicador_destinatario": parametros.ibs_cbs_indicador_destinatario}


def ibs_cbs_saida(modelo):
    """IBS/CBS do modelo para a tela: o que o modelo ajusta, o que ele herda hoje e o efetivo.

    `ibs_cbs_herdado` é o cIndOp **do serviço** do modelo e o destinatário da empresa, de agora
    (nunca uma cópia guardada no modelo); `ibs_cbs_efetivo` é o que valeria ao gerar um rascunho
    agora, com a origem de cada campo.
    """
    parametros = ParametrosFiscais.obter()
    do_servico = {
        "codigo_indicador_operacao": modelo.servico.codigo_indicador_operacao
        if modelo.servico_id
        else ""
    }
    efetivo, origens, _erro = servico_nfse.resolver_ibs_cbs(
        None, modelo.padroes_de_ibs_cbs(), do_servico, parametros
    )
    return {
        "ibs_cbs_indicador_operacao": modelo.ibs_cbs_indicador_operacao,
        "ibs_cbs_indicador_destinatario": modelo.ibs_cbs_indicador_destinatario,
        "ibs_cbs_herdado": {**ibs_cbs_da_empresa(), **do_servico},
        "ibs_cbs_efetivo": {**(efetivo or {}), "origens": origens},
    }


def local_prestacao_saida(modelo):
    """Município da prestação do modelo para a tela: o que ele define e o que valeria hoje."""
    parametros = ParametrosFiscais.obter()
    permite_lp = not modelo.servico_id or local_prestacao.permite_municipio_prestacao(
        modelo.servico.codigo_tributacao_nacional
    )
    codigo_modelo = modelo.codigo_municipio_prestacao if permite_lp else ""
    codigo, origem = local_prestacao.resolver(None, codigo_modelo, parametros)
    return {
        "codigo_municipio_prestacao": codigo_modelo,
        "local_prestacao_efetivo": {"codigo": codigo, "origem": origem},
    }


def modelo_saida(modelo, *, problemas=None, em_uso=0):
    """Dados do modelo para a tela, com os problemas que o impedem de gerar rascunho hoje."""
    complementos = modelo.complementos or {}
    return {
        "id": modelo.pk,
        "nome": modelo.nome,
        "ativo": modelo.ativo,
        "tomador": modelo.tomador_id,
        "tomador_nome": modelo.tomador.nome if modelo.tomador_id else "",
        "servico": modelo.servico_id,
        "servico_nome": modelo.servico.nome if modelo.servico_id else "",
        "destinatario": modelo.destinatario_id,
        "destinatario_nome": modelo.destinatario.nome if modelo.destinatario_id else "",
        "valores": modelo.valores or {},
        "tem_valor": modelos.tem_valor(modelo),
        "informacoes_complementares": complementos.get("informacoes_complementares", ""),
        "discriminacao_servico": complementos.get("discriminacao_servico", ""),
        "percentual_total_tributos_simples": complementos.get("percentual_total_tributos_simples"),
        "competencia_padrao": modelo.competencia_padrao,
        **ibs_cbs_saida(modelo),
        **local_prestacao_saida(modelo),
        "email_envio_automatico": modelo.email_envio_automatico,
        "email_avisar_cancelamento": modelo.email_avisar_cancelamento,
        "email_anexar_pdf": modelo.email_anexar_pdf,
        "email_anexar_xml": modelo.email_anexar_xml,
        "email_assunto_modelo": modelo.email_assunto_modelo,
        "email_corpo_modelo": modelo.email_corpo_modelo,
        "email_copias_fixas": modelo.email_copias_fixas,
        "agendamentos_em_uso": em_uso,
        "problemas": problemas or {},
        "atualizado_em": modelo.atualizado_em,
    }


class AgendamentoEntrada(serializers.Serializer):
    """Corpo de criação/alteração do agendamento. Campos ausentes ficam como estão (PATCH)."""

    nome = serializers.CharField(max_length=120, required=False, allow_blank=True)
    modelo = serializers.IntegerField(required=False)
    responsavel = serializers.IntegerField(required=False)
    frequencia = serializers.ChoiceField(choices=Agendamento.Frequencia.choices, required=False)
    intervalo = serializers.IntegerField(required=False)
    dias_semana = serializers.ListField(child=serializers.IntegerField(), required=False)
    dia_do_mes = serializers.IntegerField(required=False, allow_null=True)
    mes = serializers.IntegerField(required=False, allow_null=True)
    hora = serializers.TimeField(required=False, input_formats=["%H:%M", "%H:%M:%S"])
    data_inicio = serializers.DateField(required=False)
    data_fim = serializers.DateField(required=False, allow_null=True)
    max_execucoes = serializers.IntegerField(required=False, allow_null=True)


class PreviaDeDatasEntrada(AgendamentoEntrada):
    """Regra a pré-visualizar (não grava nada). `agendamento` aproveita as execuções já feitas."""

    agendamento = serializers.IntegerField(required=False)
    quantidade = serializers.IntegerField(required=False, min_value=1, max_value=24, default=6)


def instante_saida(instante):
    """Um instante da série para a tela: UTC e a data/hora de Brasília."""
    from agendamentos import recorrencia

    local = instante.astimezone(recorrencia.FUSO)
    return {
        "instante": instante,
        "data": local.date().isoformat(),
        "hora": local.strftime("%H:%M"),
        "dia_da_semana": local.weekday(),
    }


def agendamento_saida(agendamento, *, proximas=None):
    """Dados do agendamento para a tela."""
    return {
        "id": agendamento.pk,
        "nome": agendamento.nome,
        "modelo": agendamento.modelo_id,
        "modelo_nome": agendamento.modelo.nome,
        "responsavel": agendamento.responsavel_id,
        "responsavel_email": agendamento.responsavel_email,
        "frequencia": agendamento.frequencia,
        "frequencia_rotulo": agendamento.get_frequencia_display(),
        "intervalo": agendamento.intervalo,
        "dias_semana": agendamento.dias_semana or [],
        "dia_do_mes": agendamento.dia_do_mes,
        "mes": agendamento.mes,
        "hora": agendamento.hora.strftime("%H:%M"),
        "data_inicio": agendamento.data_inicio,
        "data_fim": agendamento.data_fim,
        "max_execucoes": agendamento.max_execucoes,
        "situacao": agendamento.situacao,
        "situacao_rotulo": agendamento.get_situacao_display(),
        "motivo_situacao": agendamento.motivo_situacao,
        "execucoes_realizadas": agendamento.execucoes_realizadas,
        "proxima_execucao": agendamento.proxima_execucao,
        "proximas": [instante_saida(i) for i in proximas or []],
    }


class ExecucaoSerializer(serializers.ModelSerializer):
    """Linha do histórico de execuções."""

    agendamento_nome = serializers.CharField(source="agendamento.nome", read_only=True)
    situacao_rotulo = serializers.CharField(source="get_situacao_display", read_only=True)
    nfse_situacao = serializers.CharField(source="nfse.situacao", read_only=True, default=None)

    class Meta:
        model = ExecucaoAgendamento
        fields = [
            "id", "agendamento", "agendamento_nome", "data_execucao", "previsto_para", "situacao",
            "situacao_rotulo", "erro", "nfse", "nfse_situacao", "concluido_em",
        ]  # fmt: skip


def variaveis_do_texto():
    """Variáveis aceitas no texto complementar do modelo."""
    return modelos.VARIAVEIS_DO_TEXTO
