"""Serializers da API de administração (Master)."""

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as ErroDjango
from rest_framework import serializers

from core import cnaes, naturezas_juridicas
from core.models import Empresa, Municipio, ServicoOficial, Usuario, VinculoUsuarioEmpresa
from core.permissoes import catalogo
from core.services import acesso
from core.validators import normalizar_cnpj, validar_cnpj


class ServicoOficialResumoSerializer(serializers.ModelSerializer):
    """Resumo de serviço oficial para seleção em empresa e cadastro de serviço."""

    cnae_formatado = serializers.CharField(read_only=True)

    class Meta:
        model = ServicoOficial
        fields = [
            "id",
            "codigo_cnae",
            "cnae_formatado",
            "descricao_cnae",
            "codigo_tributacao_nacional",
            "descricao_item_lc116",
            "nbs",
            "cst_ibs_cbs",
            "c_class_trib",
            "descricao_class_trib",
            "codigo_indicador_operacao",
            "local_fornecimento",
            "ativo",
        ]


class EmpresaSerializer(serializers.ModelSerializer):
    """Empresa (tenant) com dados completos do Cartão CNPJ. O CNPJ só é definido na criação."""

    cnpj_formatado = serializers.CharField(read_only=True)
    nome_exibicao = serializers.CharField(required=False, allow_blank=True, max_length=120)
    natureza_juridica_formatada = serializers.SerializerMethodField()
    natureza_juridica_descricao = serializers.SerializerMethodField()
    cnae_principal_formatado = serializers.SerializerMethodField()
    cnae_principal_descricao = serializers.SerializerMethodField()
    municipio_nome = serializers.SerializerMethodField()
    servicos_oficiais = serializers.PrimaryKeyRelatedField(
        many=True, queryset=ServicoOficial.objects.all(), required=False
    )
    servicos_oficiais_detalhes = ServicoOficialResumoSerializer(
        source="servicos_oficiais", many=True, read_only=True
    )

    CAMPOS_VALIDACAO = (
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

    class Meta:
        model = Empresa
        fields = [
            "id",
            "razao_social",
            "nome_fantasia",
            "nome_exibicao",
            "cnpj",
            "cnpj_formatado",
            "data_abertura",
            "porte",
            "codigo_natureza_juridica",
            "natureza_juridica_formatada",
            "natureza_juridica_descricao",
            "cnae_principal",
            "cnae_principal_formatado",
            "cnae_principal_descricao",
            "cnaes_secundarios",
            "cep",
            "logradouro",
            "numero",
            "complemento",
            "bairro",
            "codigo_municipio",
            "municipio_nome",
            "inscricao_municipal",
            "email",
            "telefone",
            "optante_simples",
            "forma_apuracao",
            "regime_apuracao_simples",
            "schema_name",
            "ativo",
            "servicos_oficiais",
            "servicos_oficiais_detalhes",
            "criado_em",
            "atualizado_em",
        ]
        read_only_fields = ["schema_name", "criado_em", "atualizado_em"]
        extra_kwargs = {
            "cnpj": {"validators": [], "max_length": 18},
            "data_abertura": {"required": False, "allow_null": True},
            "codigo_natureza_juridica": {"max_length": 6, "required": False, "allow_blank": True},
            "cnae_principal": {"max_length": 10, "required": False, "allow_blank": True},
            "cep": {"max_length": 10, "required": False, "allow_blank": True},
            "codigo_municipio": {"max_length": 9, "required": False, "allow_blank": True},
            "telefone": {"max_length": 30, "required": False, "allow_blank": True},
            "regime_apuracao_simples": {"required": False, "allow_null": True},
        }

    def get_natureza_juridica_formatada(self, empresa):
        """Código da natureza jurídica no formato 000-0."""
        return naturezas_juridicas.formatar_codigo(empresa.codigo_natureza_juridica)

    def get_natureza_juridica_descricao(self, empresa):
        """Descrição oficial da natureza jurídica cadastrada."""
        registro = naturezas_juridicas.obter(empresa.codigo_natureza_juridica)
        return registro["descricao"] if registro else ""

    def get_cnae_principal_formatado(self, empresa):
        """Código do CNAE principal no formato 0000-0/00."""
        return cnaes.formatar_cnae(empresa.cnae_principal)

    def get_cnae_principal_descricao(self, empresa):
        """Descrição oficial do CNAE principal cadastrado."""
        registro = cnaes.obter(empresa.cnae_principal)
        return registro["descricao"] if registro else ""

    def get_municipio_nome(self, empresa):
        """Nome e UF do município da empresa."""
        if not empresa.codigo_municipio:
            return ""
        municipio = Municipio.objects.filter(codigo=empresa.codigo_municipio).first()
        return f"{municipio.nome}/{municipio.uf}" if municipio else ""

    def validate_cnpj(self, valor):
        """Normaliza, valida os dígitos e impede duplicidade e troca de CNPJ."""
        cnpj = normalizar_cnpj(valor)
        try:
            validar_cnpj(cnpj)
        except ErroDjango as erro:
            raise serializers.ValidationError(erro.messages) from None
        if self.instance is not None:
            if cnpj != self.instance.cnpj:
                raise serializers.ValidationError("O CNPJ de uma empresa não pode ser alterado.")
            return cnpj
        if Empresa.objects.filter(cnpj=cnpj).exists():
            raise serializers.ValidationError("Já existe uma empresa com este CNPJ.")
        return cnpj

    def validate(self, atributos):
        """Aplica alias `nome_exibicao` e valida todas as regras via `Empresa.clean()`."""
        if "nome_exibicao" in atributos:
            legado = atributos.pop("nome_exibicao")
            if "nome_fantasia" not in atributos:
                atributos["nome_fantasia"] = legado

        base = (
            {campo: getattr(self.instance, campo) for campo in self.CAMPOS_VALIDACAO}
            if self.instance is not None
            else {}
        )
        base.update({k: v for k, v in atributos.items() if k in self.CAMPOS_VALIDACAO})
        candidato = Empresa(**base)
        if self.instance is not None:
            candidato.pk = self.instance.pk
        try:
            candidato.clean()
        except ErroDjango as erro:
            raise serializers.ValidationError(erro.message_dict) from None

        for campo in (
            "codigo_natureza_juridica",
            "cnae_principal",
            "cnaes_secundarios",
            "cep",
            "telefone",
            "codigo_municipio",
        ):
            if campo in atributos:
                atributos[campo] = getattr(candidato, campo)
        return atributos


class UsuarioSerializer(serializers.ModelSerializer):
    """Usuário. A senha é opcional (quem entra só por Google não precisa) e nunca é devolvida."""

    senha = serializers.CharField(
        write_only=True, required=False, allow_blank=False, trim_whitespace=False
    )
    mfa_ativo = serializers.SerializerMethodField()

    class Meta:
        model = Usuario
        fields = [
            "id",
            "email",
            "nome",
            "is_active",
            "is_master",
            "senha",
            "mfa_ativo",
            "criado_em",
            "atualizado_em",
        ]
        read_only_fields = ["criado_em", "atualizado_em"]
        extra_kwargs = {"email": {"validators": []}}

    def get_mfa_ativo(self, usuario):
        """Indica se o usuário já configurou o 2FA."""
        return acesso.usuario_tem_2fa(usuario)

    def validate_email(self, valor):
        """E-mail em minúsculas e único sem diferenciar maiúsculas."""
        email = valor.strip().lower()
        existentes = Usuario.objects.filter(email__iexact=email)
        if self.instance is not None:
            existentes = existentes.exclude(pk=self.instance.pk)
        if existentes.exists():
            raise serializers.ValidationError("Já existe um usuário com este e-mail.")
        return email

    def validate_senha(self, valor):
        """Aplica as regras de senha do Django."""
        try:
            validate_password(valor, user=self.instance)
        except ErroDjango as erro:
            raise serializers.ValidationError(list(erro.messages)) from None
        return valor

    def validate(self, atributos):
        """Impede o Master de remover o próprio acesso (evita trancar o sistema)."""
        solicitante = self.context["request"].user
        if self.instance is not None and self.instance.pk == solicitante.pk:
            if atributos.get("is_active") is False:
                raise serializers.ValidationError(
                    {"is_active": "Você não pode desativar o próprio usuário."}
                )
            if atributos.get("is_master") is False:
                raise serializers.ValidationError(
                    {"is_master": "Você não pode remover o próprio papel Master."}
                )
        return atributos


class VinculoSerializer(serializers.ModelSerializer):
    """Vínculo usuário × empresa. Usuário e empresa só são definidos na criação."""

    usuario_email = serializers.CharField(source="usuario.email", read_only=True)
    empresa_razao_social = serializers.CharField(source="empresa.razao_social", read_only=True)
    empresa_cnpj = serializers.CharField(source="empresa.cnpj", read_only=True)
    criado_por_email = serializers.CharField(
        source="criado_por.email", read_only=True, default=None
    )
    permissoes_efetivas = serializers.SerializerMethodField()

    class Meta:
        model = VinculoUsuarioEmpresa
        fields = [
            "id",
            "usuario",
            "usuario_email",
            "empresa",
            "empresa_razao_social",
            "empresa_cnpj",
            "perfil",
            "permissoes_extras",
            "permissoes_removidas",
            "permissoes_efetivas",
            "ativo",
            "criado_por_email",
            "criado_em",
            "atualizado_em",
        ]
        read_only_fields = ["criado_em", "atualizado_em"]
        # A unicidade do par é verificada em `validate` (com mensagem em português).
        validators = []

    def get_permissoes_efetivas(self, vinculo):
        """Permissões que o usuário tem de fato nesta empresa."""
        return sorted(vinculo.permissoes_efetivas())

    def validate(self, atributos):
        """Impede trocar usuário/empresa, duplicar o par e usar permissões fora do catálogo."""
        if self.instance is not None:
            for campo in ("usuario", "empresa"):
                if campo in atributos and atributos[campo] != getattr(self.instance, campo):
                    raise serializers.ValidationError(
                        {campo: "Não pode ser alterado; crie outro vínculo."}
                    )
        else:
            if VinculoUsuarioEmpresa.objects.filter(
                usuario=atributos["usuario"], empresa=atributos["empresa"]
            ).exists():
                raise serializers.ValidationError("Este usuário já tem vínculo com esta empresa.")

        candidato = self.instance or VinculoUsuarioEmpresa()
        for campo in ("perfil", "permissoes_extras", "permissoes_removidas"):
            if campo in atributos:
                setattr(candidato, campo, atributos[campo])
        try:
            candidato.clean()
        except ErroDjango as erro:
            raise serializers.ValidationError(erro.message_dict) from None
        return atributos


def descrever_catalogo():
    """Catálogo de permissões como lista `{nome, descricao}` ordenada."""
    return [{"nome": nome, "descricao": desc} for nome, desc in sorted(catalogo().items())]
