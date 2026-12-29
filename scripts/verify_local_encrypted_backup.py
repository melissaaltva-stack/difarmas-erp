#!/usr/bin/env python3
"""Offline reader for Farmi encrypted browser backup v1. No network or writes.
Requires the cryptography Python package. Never prints source records.
Passphrase is obtained by getpass, never from command line, env or a file.
"""
import argparse
import base64
import getpass
import io
import json
import sys
from pathlib import Path
from verify_backup_export import read_verified_payload, reconcile_manifest

FORMAT = "farmi-local-encrypted-backup-v1"
ITERATIONS = 600000
MAX_FILE = 96 * 1024 * 1024

def decrypt_and_verify(path, passphrase, expected_checksum, expected_invoice_count):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    from cryptography.hazmat.primitives import hashes
    if not path.is_file() or path.is_symlink() or path.stat().st_size > MAX_FILE:
        raise ValueError("Invalid file")
    with path.open("rb") as stream:
        envelope = json.loads(stream.read(MAX_FILE + 1))
    if not isinstance(envelope, dict) or envelope.get("format") != FORMAT or envelope.get("kdf") != "PBKDF2-SHA256" or envelope.get("iterations") != ITERATIONS or envelope.get("cipher") != "AES-256-GCM":
        raise ValueError("Invalid format")
    salt, iv, ciphertext = (base64.b64decode(envelope[key], validate=True) for key in ("salt", "iv", "ciphertext"))
    if len(salt) != 16 or len(iv) != 12 or not 17 <= len(ciphertext) <= 64 * 1024 * 1024 + 16:
        raise ValueError("Invalid ciphertext")
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITERATIONS).derive(passphrase.encode("utf-8"))
    plaintext = AESGCM(key).decrypt(iv, ciphertext, FORMAT.encode())
    payload = read_verified_payload(io.BytesIO(plaintext), expected_checksum)
    counts = reconcile_manifest(payload, expected_invoice_count)
    return {"payloadFormat": payload["format"], "invoiceCount": counts["invoice_registry"], "sectionCounts": counts,
            "decryptionAndManifestVerified": True, "databaseRestored": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--expected-checksum", required=True)
    parser.add_argument("--expected-invoice-count", type=int, required=True)
    args = parser.parse_args()
    try:
        if args.expected_invoice_count < 0:
            raise ValueError()
        result = decrypt_and_verify(args.file, getpass.getpass("Frase de cifrado (no se muestra): "), args.expected_checksum, args.expected_invoice_count)
    except ImportError:
        print("FALLO: falta cryptography; no se verificó la copia.", file=sys.stderr)
        return 1
    except Exception:
        print("FALLO: descifrado o conciliación no confirmados. No restaurar ni borrar copias.", file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return 0

if __name__ == "__main__":
    sys.exit(main())
