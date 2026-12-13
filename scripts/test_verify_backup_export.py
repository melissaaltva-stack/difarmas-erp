"""Synthetic only; no real data or keys leave the test process."""
import hashlib
import io
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from verify_backup_export import verify, verify_stream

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

if __name__ == "__main__":
    unittest.main()
