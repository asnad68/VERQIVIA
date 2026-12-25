import os
import tempfile
import unittest
from pathlib import Path

from scripts.backup_crypto import BackupCryptoError, decrypt_file, encrypt_file


class BackupCryptoTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.source = self.root / "source.bin"
        self.encrypted = self.root / "backup.v2.enc"
        self.restored = self.root / "restored.bin"
        self.passphrase = os.urandom(40)

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_streaming_round_trip_for_multi_chunk_backup(self):
        original = os.urandom(2 * 1024 * 1024 + 137)
        self.source.write_bytes(original)
        encrypt_file(self.source, self.encrypted, self.passphrase)
        self.assertNotEqual(self.source.read_bytes(), self.encrypted.read_bytes())
        decrypt_file(self.encrypted, self.restored, self.passphrase)
        self.assertEqual(self.restored.read_bytes(), original)
        self.assertFalse(self.restored.stat().st_mode & 0o077)

    def test_modified_ciphertext_is_rejected_without_exposing_plaintext(self):
        self.source.write_bytes(b"VERQIVIA backup payload")
        encrypt_file(self.source, self.encrypted, self.passphrase)
        encrypted = bytearray(self.encrypted.read_bytes())
        encrypted[40] ^= 0x01
        self.encrypted.write_bytes(encrypted)
        with self.assertRaises(BackupCryptoError):
            decrypt_file(self.encrypted, self.restored, self.passphrase)
        self.assertFalse(self.restored.exists())

    def test_wrong_passphrase_is_rejected(self):
        self.source.write_bytes(b"private backup data")
        encrypt_file(self.source, self.encrypted, self.passphrase)
        with self.assertRaises(BackupCryptoError):
            decrypt_file(self.encrypted, self.restored, os.urandom(40))
        self.assertFalse(self.restored.exists())

    def test_malformed_header_is_rejected(self):
        self.encrypted.write_bytes(b"not-a-verqivia-backup")
        with self.assertRaises(BackupCryptoError):
            decrypt_file(self.encrypted, self.restored, self.passphrase)

    def test_input_and_output_cannot_be_the_same_file(self):
        self.source.write_bytes(b"payload")
        with self.assertRaises(BackupCryptoError):
            encrypt_file(self.source, self.source, self.passphrase)


if __name__ == "__main__":
    unittest.main()
