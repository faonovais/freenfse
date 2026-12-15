"""Preenche dados fiscais e município das empresas existentes a partir dos parâmetros do tenant."""

from django.db import migrations


def preencher_dados_fiscais_empresas(apps, schema_editor):
    """Copia município emissor e regime do tenant para empresas criadas antes da 0.4.0."""
    if getattr(schema_editor.connection, "schema_name", "public") != "public":
        return

    banco = schema_editor.connection.alias
    conn = schema_editor.connection
    Empresa = apps.get_model("core", "Empresa")

    for empresa in (
        Empresa.objects.using(banco).exclude(schema_name__in=("", "public")).order_by("pk")
    ):
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = %s AND table_name = 'fiscal_parametrosfiscais'
                """,
                [empresa.schema_name],
            )
            if cursor.fetchone() is None:
                continue
            schema_sql = conn.ops.quote_name(empresa.schema_name)
            cursor.execute(
                f"SELECT codigo_municipio_emissor, regime_tributario, regime_apuracao_simples "
                f"FROM {schema_sql}.fiscal_parametrosfiscais WHERE id = 1"
            )
            linha = cursor.fetchone()
        if linha is None:
            continue

        codigo_municipio_emissor, regime_tributario, regime_apuracao_simples = linha
        campos = []
        municipio = (codigo_municipio_emissor or "").strip()
        if not empresa.codigo_municipio and municipio:
            empresa.codigo_municipio = municipio
            campos.append("codigo_municipio")

        if (
            empresa.forma_apuracao == "outro"
            and not empresa.optante_simples
            and empresa.regime_apuracao_simples is None
        ):
            regime = (regime_tributario or "outro").strip() or "outro"
            optante = regime in ("mei", "simples_nacional")
            apuracao = regime_apuracao_simples if regime == "simples_nacional" else None
            if regime != "outro" or optante or apuracao is not None:
                empresa.forma_apuracao = regime
                empresa.optante_simples = optante
                empresa.regime_apuracao_simples = apuracao
                campos.extend(["forma_apuracao", "optante_simples", "regime_apuracao_simples"])

        if campos:
            empresa.save(using=banco, update_fields=campos)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0009_empresa_dados_cadastrais"),
    ]

    operations = [
        migrations.RunPython(preencher_dados_fiscais_empresas, migrations.RunPython.noop),
    ]
