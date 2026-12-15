#!/usr/bin/env python3
"""Offline custody of a verified Farmi export; never connects to Farmi or uploads.
The destination must be an operator-selected independent location.
"""
import argparse
import hashlib
import io
import json
import re
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from verify_backup_export import MAX_BYTES, read_verified_payload, reconcile_manifest

def gpg_base(home):
    args = ["gpg", "--no-options", "--batch", "--no-tty"]
    if home is not None:
        args += ["--homedir", str(home)]
    return args

def validate(data, checksum, count):
    payload = read_verified_payload(io.BytesIO(data), checksum)
    return payload["format"], reconcile_manifest(payload, count)

def read_bounded(path):
    if not path.is_file() or path.is_symlink():
        raise ValueError("Archivo no reconocido.")
    with path.open("rb") as stream:
        data = stream.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Archivo demasiado grande.")
    return data

def decrypt_verified_bytes(path, checksum, count, fingerprint, home=None):
    if not re.fullmatch(r"[A-F0-9]{40}|[A-F0-9]{64}", fingerprint):
        raise ValueError("Huella de clave de cifrado inválida.")
    if not path.is_file() or path.is_symlink():
        raise ValueError("Copia cifrada no reconocida.")
    result = subprocess.run(gpg_base(home) + ["--status-fd", "2", "--max-output", str(MAX_BYTES), "--decrypt", str(path)],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
    # GPG must authenticate the ciphertext and actually use the pinned key.
    # No plaintext is saved to a file or printed.
    status = result.stderr.decode("utf-8", errors="replace").splitlines()
    keys = [line.split()[2] for line in status if line.startswith("[GNUPG:] DECRYPTION_KEY ") and len(line.split()) >= 3]
    if result.returncode or "[GNUPG:] DECRYPTION_OKAY" not in status or fingerprint not in keys:
        raise ValueError("Descifrado autenticado con la clave indicada no confirmado.")
    validate(result.stdout, checksum, count)
    return result.stdout

def decrypt_checked(path, checksum, count, fingerprint, home=None):
    return validate(decrypt_verified_bytes(path, checksum, count, fingerprint, home), checksum, count)

def create_custody(source, destination, checksum, count, fingerprint, home=None):
    if not re.fullmatch(r"[A-F0-9]{40}|[A-F0-9]{64}", fingerprint):
        raise ValueError("Usa la huella completa de una clave de cifrado, no un correo.")
    if count < 0:
        raise ValueError("Conteo esperado inválido.")
    if source.is_symlink() or destination.is_symlink() or not destination.is_dir():
        raise ValueError("Origen o destino no reconocido.")
    source = source.resolve(strict=True)
    destination = destination.resolve(strict=True)
    if destination == source.parent or source.parent in destination.parents:
        raise ValueError("Selecciona una ubicación separada del archivo descargado.")
    data = read_bounded(source)
    version, counts = validate(data, checksum, count)
    folder = destination / ("Farmi-web-custodia-" + uuid.uuid4().hex)
    folder.mkdir(mode=0o700, exist_ok=False)
    partial = folder / "backup.gpg.partial"
    encrypted = folder / "backup.gpg"
    try:
        # Exact encryption key/subkey fingerprint, never automatic key discovery.
        result = subprocess.run(gpg_base(home) + ["--trust-model", "always", "--recipient", fingerprint + "!", "--output", str(partial), "--encrypt"],
                                input=data, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300)
        if result.returncode or not partial.is_file() or partial.is_symlink():
            raise ValueError("No se completó el cifrado.")
        recovered_version, recovered_counts = decrypt_checked(partial, checksum, count, fingerprint, home)
        if (recovered_version, recovered_counts) != (version, counts):
            raise ValueError("La copia recuperada no coincide.")
        # Exclusive new directory; publish only after successful recovery.
        ciphertext = read_bounded(partial)
        partial.rename(encrypted)
        receipt = {"kind": "FARMI_WEB_CUSTODY_CHECK_V1", "verifiedAt": datetime.now(timezone.utc).isoformat(),
                   "payloadFormat": version, "payloadSha256": checksum, "ciphertextSha256": hashlib.sha256(ciphertext).hexdigest(),
                   "ciphertextBytes": len(ciphertext), "invoiceCount": counts["invoice_registry"],
                   "sectionCounts": counts, "encryptionKeyFingerprint": fingerprint,
                   "decryptionAndManifestVerified": True, "databaseRestored": False,
                   "independentStorageOperatorSelected": True, "physicalIndependenceVerified": False}
        with (folder / "custody-receipt.json").open("x", encoding="utf-8") as file:
            json.dump(receipt, file, indent=2, sort_keys=True)
            file.write("\n")
        return folder, receipt
    except Exception:
        # Preserve evidence and original; incomplete directory is not certified.
        # Never delete an existing backup or its source, even on failure.
        raise

def verify_custody(folder, checksum, count, fingerprint, expected_ciphertext_sha256, home=None):
    """Re-read an independent copy. Trusted hashes must come from outside it."""
    if not re.fullmatch(r"[a-f0-9]{64}", expected_ciphertext_sha256) or count < 0:
        raise ValueError("Metadatos esperados inválidos.")
    if not folder.is_dir() or folder.is_symlink():
        raise ValueError("Carpeta de custodia no reconocida.")
    folder = folder.resolve(strict=True)
    if {p.name for p in folder.iterdir()} != {"backup.gpg", "custody-receipt.json"}:
        raise ValueError("Custodia incompleta o archivos inesperados.")
    encrypted = folder / "backup.gpg"
    receipt_path = folder / "custody-receipt.json"
    if receipt_path.is_symlink() or not receipt_path.is_file() or receipt_path.stat().st_size > 65536:
        raise ValueError("Recibo inválido.")
    receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
    data = read_bounded(encrypted)
    actual_hash = hashlib.sha256(data).hexdigest()
    if not isinstance(receipt, dict) or actual_hash != expected_ciphertext_sha256:
        raise ValueError("Huella del archivo cifrado no coincide.")
    expected = {"kind": "FARMI_WEB_CUSTODY_CHECK_V1", "payloadSha256": checksum,
                "ciphertextSha256": actual_hash, "ciphertextBytes": len(data),
                "invoiceCount": count, "encryptionKeyFingerprint": fingerprint,
                "decryptionAndManifestVerified": True, "databaseRestored": False,
                "physicalIndependenceVerified": False, "independentStorageOperatorSelected": True}
    if any(type(receipt.get(k)) is not type(v) or receipt.get(k) != v for k, v in expected.items()):
        raise ValueError("Recibo no coincide con los metadatos confiables.")
    version, counts = decrypt_checked(encrypted, checksum, count, fingerprint, home)
    if receipt.get("payloadFormat") != version or receipt.get("sectionCounts") != counts:
        raise ValueError("Manifiesto recuperado no coincide.")
    if hashlib.sha256(read_bounded(encrypted)).hexdigest() != actual_hash:
        raise ValueError("El archivo cambió durante la comprobación.")
    return {"kind": "FARMI_WEB_CUSTODY_RECHECK_V1", "verifiedAt": datetime.now(timezone.utc).isoformat(),
            "payloadFormat": version, "payloadSha256": checksum, "ciphertextSha256": actual_hash,
            "invoiceCount": counts["invoice_registry"], "sectionCounts": counts,
            "decryptionAndManifestVerified": True, "databaseRestored": False,
            "physicalIndependenceVerified": False}

def main_recheck(argv):
    parser = argparse.ArgumentParser(description="Revalidar custodia cifrada sin escribir archivos.")
    parser.add_argument("folder", type=Path)
    parser.add_argument("--expected-checksum", required=True)
    parser.add_argument("--expected-invoice-count", required=True, type=int)
    parser.add_argument("--encryption-fingerprint", required=True)
    parser.add_argument("--expected-ciphertext-sha256", required=True)
    parser.add_argument("--gnupg-home", type=Path)
    args = parser.parse_args(argv)
    try:
        result = verify_custody(args.folder, args.expected_checksum, args.expected_invoice_count,
                                args.encryption_fingerprint.upper(), args.expected_ciphertext_sha256, args.gnupg_home)
    except (OSError, ValueError, UnicodeError, RecursionError, subprocess.SubprocessError):
        print("FALLO: copia independiente no comprobada; no restaurar ni eliminar respaldos.", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0

def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--recheck":
        return main_recheck(sys.argv[2:])

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--expected-checksum", required=True)
    parser.add_argument("--expected-invoice-count", required=True, type=int)
    parser.add_argument("--encryption-fingerprint", required=True)
    parser.add_argument("--gnupg-home", type=Path)
    args = parser.parse_args()
    try:
        folder, receipt = create_custody(args.source, args.destination, args.expected_checksum,
            args.expected_invoice_count, args.encryption_fingerprint.upper(), args.gnupg_home)
    except (OSError, ValueError, UnicodeError, RecursionError, subprocess.SubprocessError):
        print("FALLO: custodia no confirmada. Conserva el original y revisa la clave, destino y manifiesto.", file=sys.stderr)
        return 1
    print("Copia cifrada y descifrado comprobados: " + str(folder))
    print("SHA-256 del cifrado: " + receipt["ciphertextSha256"])
    print("Correlativos conciliados: " + str(receipt["invoiceCount"]))
    print("No acredita restauración de base de datos ni independencia física del medio.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
