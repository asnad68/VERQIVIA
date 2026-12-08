"""Local regression tests for the deployment smoke verifier."""
import copy
import unittest

from scripts.check_public_demo import (
    SmokeCheckError,
    _read_local_json,
    validate_demo_payloads,
    validate_local_fixtures,
)


class PublicDemoSmokeTests(unittest.TestCase):
    def setUp(self):
        self.payloads = {
            "bundle": _read_local_json("data/demo-bundle.json"),
            "proof": _read_local_json("data/demo-proof.json"),
            "registry": _read_local_json("data/demo-issuer-registry.json"),
            "profile": _read_local_json("data/portable-profile-demo.json"),
            "discovery": _read_local_json(".well-known/verqivia.json"),
        }

    def validate(self, **overrides):
        payloads = copy.deepcopy(self.payloads)
        payloads.update(overrides)
        return validate_demo_payloads(**payloads)

    def test_published_local_demo_fixture_has_a_valid_signature(self):
        report = validate_local_fixtures()
        self.assertEqual(report["identity"], "NTH-000001")
        self.assertEqual(report["envelope_id"], "CRD-000002")
        self.assertTrue(all(report["proof_checks"].values()))

    def test_modified_identity_is_rejected_by_resource_binding(self):
        bundle = copy.deepcopy(self.payloads["bundle"])
        bundle["identities"][0]["claims"][0]["statement"] = "modified after signing"
        with self.assertRaisesRegex(SmokeCheckError, "failed cryptographic verification"):
            self.validate(bundle=bundle)

    def test_modified_signature_is_rejected(self):
        proof = copy.deepcopy(self.payloads["proof"])
        signature = proof["proof"]["signature"]
        proof["proof"]["signature"] = ("A" if signature[0] != "A" else "B") + signature[1:]
        with self.assertRaises(SmokeCheckError):
            self.validate(proof=proof)

    def test_profile_cannot_advertise_a_different_resource_hash(self):
        profile = copy.deepcopy(self.payloads["profile"])
        profile["proofs"][0]["resource_hash"] = "0" * 64
        with self.assertRaisesRegex(SmokeCheckError, "Portable profile hash"):
            self.validate(profile=profile)

    def test_non_demo_fixture_is_not_accepted(self):
        bundle = copy.deepcopy(self.payloads["bundle"])
        bundle["demo"] = False
        with self.assertRaisesRegex(SmokeCheckError, "explicitly be marked"):
            self.validate(bundle=bundle)


if __name__ == "__main__":
    unittest.main()
