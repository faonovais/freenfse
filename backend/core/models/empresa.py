"""Empresa (tenant) e domínio (schema público)."""

import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import models
from django.utils import timezone
from django_tenants.models import DomainMixin, TenantMixin

from core import cnaes, naturezas_juridicas
from core.validators import formatar_cnpj, normalizar_cnpj, validar_cnpj


class Empresa(TenantMixin):
    """Empresa (tenant): cada uma tem um schema próprio no PostgreSQL (D16)."""

    class Porte(models.TextChoices):
        """Porte empresarial no cadastro CNPJ."""

        MEI = "mei", "MEI (Microempreendedor Individual)"
        ME = "me", "ME (Microempresa)"
        EPP = "epp", "EPP (Empresa de Pequeno Porte)"
        DEMAIS = "demais", "Demais"

    class FormaApuracao(models.TextChoices):
        """Forma de apuração de imposto da empresa."""

        MEI = "mei", "MEI (SIMEI)"
        SIMPLES_NACIONAL = "simples_nacional", "Simples Nacional (ME ou EPP)"
        LUCRO_PRESUMIDO = "lucro_presumido", "Lucro presumido"
        LUCRO_REAL = "lucro_real", "Lucro real"
        IMUNE_ISENTA = "imune_isenta", "Imune ou isenta"
        OUTRO = "outro", "Outro"

    class RegimeApuracaoSimples(models.IntegerChoices):
        """`regApTribSN`: como os tributos do Simples são apurados (exigido para ME/EPP)."""

        FEDERAIS_E_MUNICIPAL_PELO_SIMPLES = 1, "Tributos federais e municipal pelo Simples"
        FEDERAIS_PELO_SIMPLES_ISSQN_FORA = 2, "Federais pelo Simples e ISSQN fora do Simples"
        FEDERAIS_E_MUNICIPAL_FORA_DO_SIMPLES = 3, "Federais e municipal fora do Simples"

    razao_social = models.CharField("razão social", max_length=200)
    nome_fantasia = models.CharField("nome fantasia", max_length=120, blank=True)
    cnpj = models.CharField("CNPJ", max_length=14, unique=True, validators=[validar_cnpj])
    data_abertura = models.DateField("data de abertura", null=True, blank=True)
    porte = models.CharField("porte", max_length=10, choices=Porte, blank=True)
    codigo_natureza_juridica = models.CharField("natureza jurídica", max_length=4, blank=True)
    cnae_principal = models.CharField("CNAE principal", max_length=7, blank=True)
    cnaes_secundarios = models.JSONField("CNAEs secundários", default=list, blank=True)

    cep = models.CharField("CEP", max_length=8, blank=True)
    logradouro = models.CharField("logradouro", max_length=200, blank=True)
    numero = models.CharField("número", max_length=30, blank=True)
    complemento = models.CharField("complemento", max_length=120, blank=True)
    bairro = models.CharField("bairro", max_length=120, blank=True)
    codigo_municipio = models.CharField("município (código IBGE)", max_length=7, blank=True)
    inscricao_municipal = models.CharField("inscrição municipal", max_length=30, blank=True)
    email = models.EmailField("e-mail", blank=True)
    telefone = models.CharField("telefone", max_length=20, blank=True)

    optante_simples = models.BooleanField("optante pelo Simples Nacional", default=False)
    forma_apuracao = models.CharField(
        "forma de apuração de imposto",
        max_length=20,
        choices=FormaApuracao,
        default=FormaApuracao.OUTRO,
    )
    regime_apuracao_simples = models.PositiveSmallIntegerField(
        "regime de apuração do Simples",
        choices=RegimeApuracaoSimples,
        null=True,
        blank=True,
    )

    ativo = models.BooleanField(default=True)
    servicos_oficiais = models.ManyToManyField(
        "core.ServicoOficial",
        blank=True,
        related_name="empresas",
        verbose_name="serviços oficiais vinculados",
    )
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    # O schema é criado ao salvar e NUNCA removido automaticamente: apagar uma
    # empresa não pode destruir XML e dados fiscais (guarda legal).
    auto_create_schema = True
    auto_drop_schema = False

    class Meta:
        verbose_name = "empresa"
        verbose_name_plural = "empresas"
        ordering = ["razao_social"]

    def __init__(self, *args, **kwargs):
        """Aceita `nome_exibicao` como alias legado de `nome_fantasia`."""
        if "nome_exibicao" in kwargs and "nome_fantasia" not in kwargs:
            kwargs["nome_fantasia"] = kwargs.pop("nome_exibicao")
        else:
            kwargs.pop("nome_exibicao", None)
        super().__init__(*args, **kwargs)

    def __str__(self):
        return f"{self.razao_social} ({self.cnpj_formatado})"

    @property
    def nome_exibicao(self):
        """Alias compatível para `nome_fantasia`."""
        return self.nome_fantasia

    @nome_exibicao.setter
    def nome_exibicao(self, valor):
        self.nome_fantasia = valor

    @property
    def cnpj_formatado(self):
        """CNPJ no formato 00.000.000/0000-00."""
        return formatar_cnpj(self.cnpj)

    def clean(self):
        """Normaliza códigos/contatos e valida referências oficiais e coerência tributária."""
        from core.services import municipios

        erros = {}
        self.razao_social = (self.razao_social or "").strip()
        self.nome_fantasia = (self.nome_fantasia or "").strip()
        self.logradouro = (self.logradouro or "").strip()
        self.numero = (self.numero or "").strip()
        self.complemento = (self.complemento or "").strip()
        self.bairro = (self.bairro or "").strip()
        self.inscricao_municipal = (self.inscricao_municipal or "").strip()
        self.email = (self.email or "").strip()

        if self.data_abertura and self.data_abertura > timezone.localdate():
            erros["data_abertura"] = "A data de abertura não pode ser uma data futura."

        self.codigo_natureza_juridica = naturezas_juridicas.normalizar_codigo(
            self.codigo_natureza_juridica
        )
        if self.codigo_natureza_juridica:
            try:
                naturezas_juridicas.validar_codigo_natureza_juridica(self.codigo_natureza_juridica)
            except ValidationError as erro:
                erros["codigo_natureza_juridica"] = erro.messages[0]

        self.cnae_principal = cnaes.normalizar_cnae(self.cnae_principal)
        if self.cnae_principal:
            try:
                cnaes.validar_codigo_cnae(self.cnae_principal)
            except ValidationError as erro:
                erros["cnae_principal"] = erro.messages[0]

        secundarios_brutos = self.cnaes_secundarios
        if secundarios_brutos in (None, ""):
            secundarios_brutos = []
        if not isinstance(secundarios_brutos, list | tuple):
            erros["cnaes_secundarios"] = "Informe os CNAEs secundários como uma lista."
        else:
            normalizados = []
            for item in secundarios_brutos:
                cod = cnaes.normalizar_cnae(item)
                if not cod:
                    continue
                try:
                    cnaes.validar_codigo_cnae(cod)
                except ValidationError as erro:
                    erros["cnaes_secundarios"] = erro.messages[0]
                    break
                if self.cnae_principal and cod == self.cnae_principal:
                    erros["cnaes_secundarios"] = (
                        "O CNAE principal não deve ser repetido nos CNAEs secundários."
                    )
                    break
                if cod not in normalizados:
                    normalizados.append(cod)
            if "cnaes_secundarios" not in erros:
                self.cnaes_secundarios = normalizados

        self.cep = re.sub(r"\D", "", str(self.cep or ""))
        if self.cep and len(self.cep) != 8:
            erros["cep"] = "O CEP deve ter 8 dígitos."

        self.telefone = re.sub(r"\D", "", str(self.telefone or ""))
        if self.telefone and len(self.telefone) not in (10, 11):
            erros["telefone"] = "Informe o telefone com DDD (10 ou 11 dígitos)."

        self.codigo_municipio = re.sub(r"\D", "", str(self.codigo_municipio or ""))
        if self.codigo_municipio:
            try:
                municipios.validar_codigo_ibge(self.codigo_municipio)
            except ValidationError as erro:
                erros["codigo_municipio"] = erro.messages[0]

        if self.email:
            try:
                validate_email(self.email)
            except ValidationError:
                erros["email"] = "Informe um e-mail válido."

        simples_formas = (self.FormaApuracao.MEI, self.FormaApuracao.SIMPLES_NACIONAL)
        if self.optante_simples and self.forma_apuracao not in simples_formas:
            erros["forma_apuracao"] = (
                "Empresas optantes pelo Simples Nacional devem usar MEI ou Simples Nacional."
            )
        if not self.optante_simples and self.forma_apuracao in simples_formas:
            erros["optante_simples"] = (
                "Para esta forma de apuração, marque Optante pelo Simples como Sim."
            )
        if self.forma_apuracao == self.FormaApuracao.MEI and self.porte not in ("", self.Porte.MEI):
            erros["porte"] = "Para apuração pelo SIMEI (MEI), o porte da empresa deve ser MEI."
        if (
            self.forma_apuracao == self.FormaApuracao.SIMPLES_NACIONAL
            and self.regime_apuracao_simples is None
        ):
            erros["regime_apuracao_simples"] = (
                "ME/EPP optante pelo Simples precisa informar como os tributos são apurados."
            )
        if (
            self.forma_apuracao != self.FormaApuracao.SIMPLES_NACIONAL
            and self.regime_apuracao_simples is not None
        ):
            erros["regime_apuracao_simples"] = (
                "Só se aplica a ME/EPP optante pelo Simples Nacional."
            )

        if erros:
            raise ValidationError(erros)

    def save(self, *args, **kwargs):
        """Normaliza o CNPJ e define o nome do schema a partir dele."""
        self.cnpj = normalizar_cnpj(self.cnpj)
        if not self.schema_name:
            self.schema_name = f"empresa_{self.cnpj.lower()}"
        super().save(*args, **kwargs)


class Dominio(DomainMixin):
    """Domínio associado a uma empresa (exigido pelo django-tenants).

    A empresa ativa é resolvida pelo cabeçalho X-Empresa (D10), não pelo
    domínio; por isso nenhum domínio é cadastrado.
    """

    class Meta:
        verbose_name = "domínio"
        verbose_name_plural = "domínios"
