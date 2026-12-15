"""CI only. Accept only synthetic fixture input, never a real backup.
Stdout is redirected directly into a disposable PostgreSQL client fixture.
"""
import csv
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from custody_backup_export import create_custody, verify_custody, decrypt_verified_bytes
from verify_backup_export import MAX_BYTES, read_verified_payload, reconcile_manifest

def clean_fixture():
    text = sys.stdin.read()
    gap = " insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values('777-890-0100000005',a,'monitor-gap-ci-only');"
    assertion = " if monitor_row->'registered' is distinct from '1'::jsonb or monitor_row->'unlinked' is distinct from '1'::jsonb or monitor_row->'gaps' is distinct from '2'::jsonb or monitor_row->'remainingAfterHighWater' is distinct from '1'::jsonb or monitor_row->'requiresReconciliation' is distinct from 'true'::jsonb then raise exception 'Gap monitor mismatch';end if;"
    clean = " if monitor_row->'registered' is distinct from '0'::jsonb or monitor_row->'unlinked' is distinct from '0'::jsonb or monitor_row->'gaps' is distinct from '0'::jsonb or monitor_row->'remainingAfterHighWater' is distinct from '4'::jsonb or monitor_row->'requiresReconciliation' is distinct from 'false'::jsonb then raise exception 'Clean monitor mismatch';end if;"
    rollback = "rollback to savepoint fiscal_shared_candidate_fixture;"
    for marker in (gap, assertion, rollback):
        if text.count(marker) != 1:
            raise ValueError("Synthetic fixture changed; review anchors")
    sys.stdout.write(text.replace(gap, "").replace(assertion, clean).replace(rollback, ""))

def recover(version, sale_id):
    raw = sys.stdin.buffer.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Synthetic envelope too large")
    envelope = json.loads(raw)
    checksum = envelope["checksum"]
    # The envelope and independent expected metadata are generated from the
    # source test database, not accepted from the copied custody receipt.
    if checksum != sys.argv[2]:
        raise ValueError("Synthetic source checksum mismatch")
    count = int(sys.argv[3])
    payload = read_verified_payload(io.BytesIO(raw), checksum)
    if payload["format"] != version:
        raise ValueError("Unexpected synthetic fixture version")
    if not any(row.get("sale_id") == sale_id for row in payload["invoice_registry"]):
        raise ValueError("Synthetic sale missing")
    if any(row.get("sale_id") == "monitor-gap-ci-only" for row in payload["invoice_registry"]):
        raise ValueError("Unreconciled negative fixture cannot be restored by strict custody")
    reconcile_manifest(payload, count)
    with tempfile.TemporaryDirectory(prefix="farmi-ci-custody-") as work:
        root = Path(work)
        home = root / "keys"; home.mkdir(mode=0o700)
        downloads = root / "downloads"; downloads.mkdir()
        destination = root / "custody"; destination.mkdir()
        medium = root / "recovery-medium"; medium.mkdir()
        source = downloads / "synthetic.json"
        source.write_bytes(raw)
        base = ["gpg", "--no-options", "--homedir", str(home), "--batch", "--no-tty"]
        try:
            subprocess.run(base + ["--pinentry-mode", "loopback", "--passphrase", "",
                "--quick-generate-key", "Farmi CI recovery <recovery@example.invalid>", "rsa2048", "encr", "1d"],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            keys = subprocess.check_output(base + ["--with-colons", "--list-keys"], stderr=subprocess.DEVNULL).decode().splitlines()
            fingerprint = next(line.split(":")[9] for line in keys if line.startswith("fpr:"))
            folder, receipt = create_custody(source, destination, checksum, count, fingerprint, home)
            copied = medium / folder.name
            shutil.copytree(folder, copied)
            # Synthetic-only: remove our temporary original to demonstrate
            # that the recovery path depends only on the copied ciphertext.
            source.unlink()
            result = verify_custody(copied, checksum, count, fingerprint, receipt["ciphertextSha256"], home)
            if result["databaseRestored"] or not result["decryptionAndManifestVerified"]:
                raise ValueError("Unexpected custody receipt")
            recovered = decrypt_verified_bytes(copied / "backup.gpg", checksum, count, fingerprint, home)
            canonical = json.loads(recovered)["payloadText"]
            if hashlib.sha256(canonical.encode("utf-8")).hexdigest() != checksum:
                raise ValueError("Recovered canonical text differs")
            csv.writer(sys.stdout, lineterminator="\n", quoting=csv.QUOTE_ALL).writerow([canonical, checksum])
        finally:
            subprocess.run(["gpgconf", "--homedir", str(home), "--kill", "gpg-agent"],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

if __name__ == "__main__":
    if sys.argv[1:] == ["--clean-fixture"]:
        clean_fixture()
    elif len(sys.argv) == 4 and sys.argv[1] == "--recover":
        recover("farmi-logical-backup-v2", "99709812")
    elif len(sys.argv) == 4 and sys.argv[1] == "--recover-v1":
        recover("farmi-logical-backup-v1", "99701002")
    else:
        raise SystemExit("CI fixture mode required")
