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

def verify_stream(stream, expected_checksum):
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
    return payload["format"]

def verify(path, expected_checksum):
    with path.open("rb") as stream:
        return verify_stream(stream, expected_checksum)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="Archivo JSON o '-' para leer desde stdin")
    parser.add_argument("--expected-checksum", required=True, help="SHA-256 obtenido por canal confiable del historial, no del archivo a verificar")
    args = parser.parse_args()
    try:
        version = verify_stream(sys.stdin.buffer, args.expected_checksum) if args.file == "-" else verify(Path(args.file), args.expected_checksum)
    except (OSError, ValueError, UnicodeError, RecursionError):
        print("FALLO: archivo, formato o checksum no válido. No restaurar.", file=sys.stderr)
        return 1
    print("Integridad SHA-256 comprobada (" + version + "). No acredita restauración ni cifrado.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
