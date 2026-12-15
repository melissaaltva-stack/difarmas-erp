"""Synthetic only; no real data or keys leave the test process."""
import hashlib
import io
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from verify_backup_export import verify, verify_stream, read_verified_payload, reconcile_manifest, LEGACY_SECTIONS, FISCAL_SECTIONS
from custody_backup_export import create_custody, decrypt_checked, verify_custody

def fixture():
    text = '{"format":"farmi-logical-backup-v2","id":9007199254740993,"amount":1.230000000000000001,"name":"Ñ"}'
    checksum = hashlib.sha256(text.encode("utf-8")).hexdigest()
    data = json.dumps({"format":"farmi-verified-export-v1","checksum":checksum,"payloadText":text,"payloadFormat":"farmi-logical-backup-v2"}, ensure_ascii=False).encode("utf-8")
    return data, checksum

class VerifiedExportTest(unittest.TestCase):
    def test_exact_stream_and_file(self):
        data, checksum = fixture()
        self.assertEqual(verify_stream(io.BytesIO(data), checksum), "farmi-logical-backup-v2")
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "fixture.json"
            path.write_bytes(data)
            self.assertEqual(verify(path, checksum), "farmi-logical-backup-v2")

    def test_rejects_modified_payload_or_untrusted_hash(self):
        data, checksum = fixture()
        with self.assertRaises(ValueError):
            verify_stream(io.BytesIO(data.replace(b"9007199254740993", b"9007199254740994")), checksum)
        with self.assertRaises(ValueError):
            verify_stream(io.BytesIO(data), "a" * 64)

    @unittest.skipUnless(shutil.which("gpg"), "GPG no disponible")
    def test_encrypted_recovery_pipe(self):
        data, checksum = fixture()
        with tempfile.TemporaryDirectory() as d:
            home = Path(d)
            home.chmod(0o700)
            base = ["gpg", "--homedir", d, "--batch", "--no-tty"]
            # Disposable test key only. No real key or passphrase is used.
            subprocess.run(base + ["--pinentry-mode", "loopback", "--passphrase", "", "--quick-generate-key", "Farmi synthetic test <test@example.invalid>", "rsa2048", "encr", "1d"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            target = home / "fixture.gpg"
            subprocess.run(base + ["--output", str(target), "--encrypt", "--recipient", "test@example.invalid"], input=data, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self.assertNotIn(b"farmi-logical-backup-v2", target.read_bytes())
            result = subprocess.run(base + ["--decrypt", str(target)], check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            self.assertEqual(verify_stream(io.BytesIO(result.stdout), checksum), "farmi-logical-backup-v2")
            broken = target.read_bytes()
            target.write_bytes(broken[:-20])
            result = subprocess.run(base + ["--decrypt", str(target)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            self.assertNotEqual(result.returncode, 0)
            subprocess.run(["gpgconf", "--homedir", d, "--kill", "gpg-agent"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

class ManifestTest(unittest.TestCase):
    def manifest(self, fiscal=False):
        data = {key: [] for key in LEGACY_SECTIONS}
        data.update(format="farmi-logical-backup-v2" if fiscal else "farmi-logical-backup-v1")
        data["erp_state"] = [{"user_id": "test-owner", "state": {"sales": [{"id": 9007199254740993, "invoiceNumber": "FAC-001"}]}}]
        data["invoice_registry"] = [{"invoice_number": "fac-001", "owner_id": "test-owner", "sale_id": "9007199254740993"}]
        if fiscal:
            data.update({key: [] for key in FISCAL_SECTIONS})
            data["fiscal_runtime"] = [{"singleton": True, "enabled": True}]
            data["fiscal_versions"] = [{"id": "auth-1"}]
            data["fiscal_snapshots"] = [{"invoice_number": "fac-001", "authorization_id": "auth-1"}]
            data["fiscal_credit_drafts"] = [{"id": "credit-1", "source_invoice": "fac-001", "authorization_id": "auth-1"}]
        return data

    def test_complete_versions(self):
        for fiscal in (False, True):
            payload = self.manifest(fiscal)
            text = json.dumps(payload)
            digest = hashlib.sha256(text.encode()).hexdigest()
            envelope = json.dumps({"format": "farmi-verified-export-v1", "checksum": digest, "payloadText": text, "payloadFormat": payload["format"]}).encode()
            self.assertEqual(reconcile_manifest(read_verified_payload(io.BytesIO(envelope), digest), 1)["invoice_registry"], 1)

    def test_missing_sections_and_counts(self):
        payload = self.manifest()
        with self.assertRaises(ValueError):
            reconcile_manifest(payload, 24)
        del payload["shared_inventory"]
        with self.assertRaises(ValueError):
            reconcile_manifest(payload)

    def test_missing_or_duplicate_registry(self):
        for scenario in ("missing", "orphan", "duplicate", "wrong_owner"):
            payload = self.manifest()
            if scenario == "missing":
                payload["invoice_registry"] = []
            elif scenario == "orphan":
                payload["erp_state"][0]["state"]["sales"] = []
            elif scenario == "duplicate":
                payload["invoice_registry"] *= 2
            else:
                payload["invoice_registry"][0]["owner_id"] = "other"
            with self.subTest(scenario=scenario), self.assertRaises(ValueError):
                reconcile_manifest(payload)

    def test_fiscal_links(self):
        for section in ("fiscal_snapshots", "fiscal_credit_drafts"):
            payload = self.manifest(True)
            payload[section][0]["authorization_id"] = "missing"
            with self.subTest(section=section), self.assertRaises(ValueError):
                reconcile_manifest(payload)

@unittest.skipUnless(shutil.which("gpg"), "GPG no disponible")
class CustodyTest(unittest.TestCase):
    def test_verified_custody_and_recovery(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            home = root / "keys"; home.mkdir(mode=0o700)
            download = root / "download"; download.mkdir()
            external = root / "external"; external.mkdir()
            source = download / "export.json"
            payload = ManifestTest().manifest(True)
            canonical = json.dumps(payload, ensure_ascii=False)
            checksum = hashlib.sha256(canonical.encode()).hexdigest()
            raw = json.dumps({"format": "farmi-verified-export-v1", "checksum": checksum, "payloadText": canonical, "payloadFormat": payload["format"]}).encode()
            source.write_bytes(raw)
            base = ["gpg", "--no-options", "--homedir", str(home), "--batch", "--no-tty"]
            try:
                subprocess.run(base + ["--pinentry-mode", "loopback", "--passphrase", "", "--quick-generate-key",
                    "Farmi custody test <custody@example.invalid>", "rsa2048", "encr", "1d"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                keys = subprocess.check_output(base + ["--with-colons", "--list-keys"], stderr=subprocess.DEVNULL).decode().splitlines()
                fingerprint = next(line.split(":")[9] for line in keys if line.startswith("fpr:"))
                with self.assertRaises(ValueError):
                    create_custody(source, external, checksum, 24, fingerprint, home)
                self.assertEqual(list(external.iterdir()), [])
                with self.assertRaises(ValueError):
                    create_custody(source, download, checksum, 1, fingerprint, home)
                folder, receipt = create_custody(source, external, checksum, 1, fingerprint, home)
                cipher = folder / "backup.gpg"
                self.assertEqual(source.read_bytes(), raw)
                self.assertEqual(set(p.name for p in folder.iterdir()), {"backup.gpg", "custody-receipt.json"})
                self.assertEqual(receipt["ciphertextSha256"], hashlib.sha256(cipher.read_bytes()).hexdigest())
                self.assertEqual(json.loads((folder / "custody-receipt.json").read_text()), receipt)
                self.assertTrue(receipt["decryptionAndManifestVerified"])
                self.assertFalse(receipt["databaseRestored"])
                self.assertFalse(receipt["physicalIndependenceVerified"])
                self.assertEqual(decrypt_checked(cipher, checksum, 1, fingerprint, home)[1]["invoice_registry"], 1)
                # Copy to a second independent fixture and re-read it without
                # relying on the original plaintext file or copied receipt alone.
                copied = root / "second-medium" / folder.name
                copied.parent.mkdir()
                shutil.copytree(folder, copied)
                before = {p.name: p.read_bytes() for p in copied.iterdir()}
                expected_cipher = receipt["ciphertextSha256"]
                result = verify_custody(copied, checksum, 1, fingerprint, expected_cipher, home)
                self.assertTrue(result["decryptionAndManifestVerified"])
                self.assertFalse(result["databaseRestored"])
                self.assertEqual(result["invoiceCount"], 1)
                self.assertEqual({p.name: p.read_bytes() for p in copied.iterdir()}, before)
                with self.assertRaises(ValueError):
                    verify_custody(copied, checksum, 1, fingerprint, "0" * 64, home)
                with self.assertRaises(ValueError):
                    verify_custody(copied, checksum, 2, fingerprint, expected_cipher, home)
                receipt_file = copied / "custody-receipt.json"
                receipt_file.write_text(json.dumps({**receipt, "databaseRestored": True}))
                with self.assertRaises(ValueError):
                    verify_custody(copied, checksum, 1, fingerprint, expected_cipher, home)
                receipt_file.write_bytes(before[receipt_file.name])
                (copied / "backup.gpg").write_bytes(before["backup.gpg"][:-20])
                with self.assertRaises(ValueError):
                    verify_custody(copied, checksum, 1, fingerprint, expected_cipher, home)
                with self.assertRaises(ValueError):
                    decrypt_checked(cipher, checksum, 1, "A" * 40, home)
                broken = external / "broken.gpg"
                broken.write_bytes(cipher.read_bytes()[:-20])
                with self.assertRaises(ValueError):
                    decrypt_checked(broken, checksum, 1, fingerprint, home)
                with self.assertRaises(ValueError):
                    create_custody(source, external, "a" * 64, 1, fingerprint, home)
                self.assertEqual(source.read_bytes(), raw)
            finally:
                subprocess.run(["gpgconf", "--homedir", str(home), "--kill", "gpg-agent"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

if __name__ == "__main__":
    unittest.main()
