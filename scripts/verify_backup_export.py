#!/usr/bin/env python3
"""Verify Farmi exact-text export locally, including decrypted stdin. No network."""
import argparse
import hashlib
import hmac
import json
import re
import sys
from decimal import Decimal
from pathlib import Path

MAX_BYTES = 512 * 1024 * 1024

def read_verified_payload(stream, expected_checksum):
    if not re.fullmatch(r"[a-f0-9]{64}", expected_checksum):
        raise ValueError("Checksum esperado inválido.")
    raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Archivo excede el límite de verificación local.")
    envelope = json.loads(raw.decode("utf-8"))
    if not isinstance(envelope, dict) or envelope.get("format") != "farmi-verified-export-v1":
        raise ValueError("Formato de exportación no compatible.")
    checksum = envelope.get("checksum")
    text = envelope.get("payloadText")
    if not isinstance(checksum, str) or not hmac.compare_digest(checksum, expected_checksum) or not isinstance(text, str):
        raise ValueError("Identidad o checksum no coincide.")
    if not hmac.compare_digest(hashlib.sha256(text.encode("utf-8")).hexdigest(), expected_checksum):
        raise ValueError("El contenido no coincide con el checksum.")
    payload = json.loads(text, parse_float=Decimal)
    if not isinstance(payload, dict) or payload.get("format") not in ("farmi-logical-backup-v1", "farmi-logical-backup-v2") or payload.get("format") != envelope.get("payloadFormat"):
        raise ValueError("Formato de respaldo no coincide.")
    return payload

def verify_stream(stream, expected_checksum):
    return read_verified_payload(stream, expected_checksum)["format"]

LEGACY_SECTIONS = (
    "erp_state", "shared_inventory", "account_workspaces", "invoice_registry",
    "inventory_audit", "commercial_audit", "collection_receipts", "hr_employees",
    "hr_attendance", "hr_leave_requests", "account_roles",
)
FISCAL_SECTIONS = (
    "fiscal_runtime", "fiscal_versions", "fiscal_snapshots",
    "fiscal_credit_drafts", "fiscal_debit_drafts",
)

def reconcile_manifest(payload, expected_invoice_count=None):
    """Check completeness and identity links; emit counts only, never records."""
    version = payload["format"]
    sections = LEGACY_SECTIONS + (FISCAL_SECTIONS if version.endswith("-v2") else ())
    for key in sections:
        if not isinstance(payload.get(key), list) or not all(isinstance(row, dict) for row in payload[key]):
            raise ValueError("Sección ausente o inválida: " + key)
    counts = {key: len(payload[key]) for key in sections}

    def identifier(value):
        if isinstance(value, bool) or not isinstance(value, (str, int)):
            raise ValueError("Identidad de registro inválida.")
        result = str(value).strip()
        if not result:
            raise ValueError("Identidad de registro vacía.")
        return result

    def invoice(value):
        if not isinstance(value, str) or not value.strip():
            raise ValueError("Correlativo ausente o inválido.")
        return value.strip().lower()

    sales, registry, owners = set(), set(), set()
    for row in payload["erp_state"]:
        owner = identifier(row.get("user_id"))
        if owner in owners:
            raise ValueError("Espacio ERP duplicado.")
        owners.add(owner)
        state = row.get("state")
        if not isinstance(state, dict) or not isinstance(state.get("sales"), list):
            raise ValueError("Historial de ventas ausente o inválido.")
        for sale in state["sales"]:
            if not isinstance(sale, dict):
                raise ValueError("Venta inválida.")
            link = (invoice(sale.get("invoiceNumber")), owner, identifier(sale.get("id")))
            if link in sales:
                raise ValueError("Venta duplicada.")
            sales.add(link)
    for row in payload["invoice_registry"]:
        link = (invoice(row.get("invoice_number")), identifier(row.get("owner_id")), identifier(row.get("sale_id")))
        if link in registry:
            raise ValueError("Registro de correlativo duplicado.")
        registry.add(link)
    for links in (sales, registry):
        if len({x[0] for x in links}) != len(links) or len({x[1:] for x in links}) != len(links):
            raise ValueError("Identidades o correlativos duplicados.")
    if sales != registry:
        raise ValueError("Ventas y correlativos no conciliados: sin registro=%d; sin venta=%d." % (len(sales-registry), len(registry-sales)))
    if expected_invoice_count is not None and counts["invoice_registry"] != expected_invoice_count:
        raise ValueError("Cantidad de correlativos distinta del punto de recuperación esperado.")
    if version.endswith("-v2"):
        runtime = payload["fiscal_runtime"]
        if len(runtime) != 1 or runtime[0].get("singleton") is not True or not isinstance(runtime[0].get("enabled"), bool):
            raise ValueError("Configuración fiscal inválida.")
        versions = {identifier(row.get("id")): row for row in payload["fiscal_versions"]}
        if len(versions) != counts["fiscal_versions"]:
            raise ValueError("Autorizaciones fiscales duplicadas.")
        numbers = {row[0] for row in registry}
        snapshots = set()
        for row in payload["fiscal_snapshots"]:
            number = invoice(row.get("invoice_number"))
            if number in snapshots or number not in numbers or identifier(row.get("authorization_id")) not in versions:
                raise ValueError("Vínculo de factura fiscal inválido.")
            snapshots.add(number)
        for key in ("fiscal_credit_drafts", "fiscal_debit_drafts"):
            ids = set()
            for row in payload[key]:
                item = identifier(row.get("id"))
                if item in ids or invoice(row.get("source_invoice")) not in snapshots or identifier(row.get("authorization_id")) not in versions:
                    raise ValueError("Vínculo de nota fiscal inválido.")
                ids.add(item)
    return counts

def verify(path, expected_checksum):
    with path.open("rb") as stream:
        return verify_stream(stream, expected_checksum)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="Archivo JSON o '-' para leer desde stdin")
    parser.add_argument("--expected-checksum", required=True, help="SHA-256 obtenido por canal confiable del historial, no del archivo a verificar")
    parser.add_argument("--check-manifest", action="store_true", help="Verifica secciones y conciliación de ventas/correlativos; imprime solo conteos")
    parser.add_argument("--expected-invoice-count", type=int, help="Cantidad esperada de correlativos, obtenida de metadatos confiables")
    args = parser.parse_args()
    if args.expected_invoice_count is not None and (not args.check_manifest or args.expected_invoice_count < 0):
        parser.error("--expected-invoice-count requiere --check-manifest y un entero no negativo")
    try:
        if args.file == "-":
            payload = read_verified_payload(sys.stdin.buffer, args.expected_checksum)
        else:
            with Path(args.file).open("rb") as stream:
                payload = read_verified_payload(stream, args.expected_checksum)
        version = payload["format"]
        counts = reconcile_manifest(payload, args.expected_invoice_count) if args.check_manifest else None
    except (OSError, ValueError, UnicodeError, RecursionError):
        print("FALLO: archivo, formato o checksum no válido. No restaurar.", file=sys.stderr)
        return 1
    print("Integridad SHA-256 comprobada (" + version + "). No acredita restauración ni cifrado.")
    if counts is not None:
        print("Manifiesto y vínculos conciliados. Conteos: " + json.dumps(counts, sort_keys=True))
        print("No acredita recuperación de Auth/Storage ni restauración operativa.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
