from pathlib import Path
import unittest


WORKFLOW_PATH = Path(__file__).resolve().parents[1] / ".github" / "workflows" / "free-backend-health.yml"


class MonitoringWorkflowSafetyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = WORKFLOW_PATH.read_text(encoding="utf-8")

    def test_synthetic_failure_is_manual_and_defaults_off(self):
        self.assertIn("simulate_failure:", self.workflow)
        self.assertIn("default: false", self.workflow)
        self.assertIn("inputs.simulate_failure", self.workflow)
        self.assertIn("Simulate a failure without contacting the production Worker", self.workflow)

    def test_synthetic_failure_precedes_live_health_request(self):
        simulation = self.workflow.index("Simulate a failure without contacting the production Worker")
        live_check = self.workflow.index("Check deployed Worker readiness and synthetic profile")
        self.assertLess(simulation, live_check)
        self.assertIn("the production API was not called", self.workflow)

    def test_simulated_incident_has_distinct_title(self):
        self.assertIn("VERQIVIA monitoring recovery drill (synthetic)", self.workflow)
        self.assertIn("VERQIVIA automated service health alert", self.workflow)

    def test_success_path_closes_real_and_synthetic_incidents(self):
        close_start = self.workflow.index("close-alert-after-recovery:")
        close_job = self.workflow[close_start:]
        self.assertIn('for title in "VERQIVIA automated service health alert" "VERQIVIA monitoring recovery drill (synthetic)"', close_job)
        self.assertIn('gh issue close "$existing" --reason completed', close_job)

    def test_incident_jobs_have_scoped_issue_permissions(self):
        self.assertIn("alert-on-failure:\n    if: failure()", self.workflow)
        self.assertIn("close-alert-after-recovery:\n    if: success()", self.workflow)
        self.assertIn("issues: write", self.workflow)


if __name__ == "__main__":
    unittest.main()
