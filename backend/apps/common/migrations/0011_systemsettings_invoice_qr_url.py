from django.db import migrations, models

DEFAULT_PAYMENT_QR_DATA = (
    "0002010102110216440384369851170404165220240369851170061661000303698511780825"
    "HDFC00000015020009776409426460010A0000005240128vyapar.179079719292@hdfcbank2742"
    "0010A0000005240124STQD632284317942095475795204541153033565802IN5912ZAMZAM FOODS"
    "6009KOZHIKODE610667357162400524STQD632284317942095475790708369851176304d5c2"
)
DEFAULT_UPI_ID = "vyapar.179079719292@hdfcbank"


def seed_default_payment_qr(apps, schema_editor):
    SystemSettings = apps.get_model("common", "SystemSettings")
    for settings in SystemSettings.objects.all():
        updated_fields = []
        if not (settings.invoice_qr_url or "").strip():
            settings.invoice_qr_url = DEFAULT_PAYMENT_QR_DATA
            updated_fields.append("invoice_qr_url")
        if not (settings.upi_id or "").strip():
            settings.upi_id = DEFAULT_UPI_ID
            updated_fields.append("upi_id")
        if updated_fields:
            settings.save(update_fields=updated_fields)


class Migration(migrations.Migration):

    dependencies = [
        ("common", "0010_systemsettings_is_telegram_backup_enabled_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="systemsettings",
            name="invoice_qr_url",
            field=models.CharField(
                blank=True,
                default=DEFAULT_PAYMENT_QR_DATA,
                help_text="Custom URL or payment QR data encoded into the QR code printed on bills, POS slips, and settlement statements",
                max_length=500,
            ),
        ),
        migrations.AlterField(
            model_name="systemsettings",
            name="upi_id",
            field=models.CharField(
                blank=True,
                default=DEFAULT_UPI_ID,
                help_text="UPI ID (VPA) for digital customer payments (e.g. zamzam@okaxis)",
                max_length=100,
            ),
        ),
        migrations.RunPython(seed_default_payment_qr, migrations.RunPython.noop),
    ]
