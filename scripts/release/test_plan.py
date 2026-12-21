"""只模拟 Git 读取，不创建远程标签或 Release。"""
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

plan = runpy.run_path(str(Path(__file__).with_name("plan-release.py")))["plan"]


class ReleasePlan(unittest.TestCase):
    def decide(self, version, before="main-old", releases=(), tag=""):
        def git(*args):
            if args[0] == "ls-tree":
                return "nsh.json" if before != "missing" else ""
            if args[0] == "show":
                return '{"version":"1.2.9","build":1}'
            if args[0] == "tag":
                return tag
            return "head" if args[1] == "HEAD" else "other"

        with patch.dict(plan.__globals__, git=git):
            return plan(version, before, releases)

    def test_requires_version_increase(self):
        for old in ("0" * 40, "missing", "main-old"):
            self.assertIsNone(self.decide("1.2.9", old))
        self.assertEqual(self.decide("1.2.10"), ("v1.2.10", ""))

    def test_rejects_invalid_or_older_versions(self):
        for value in ("1.2.8", "1.02.10", "1.2.10-beta", "1x2x10"):
            with self.assertRaises(ValueError):
                self.decide(value)

    def test_conflicting_tag_and_draft_retry(self):
        draft = dict(tag_name="v1.2.10", draft=True, prerelease=False)
        self.assertEqual(self.decide("1.2.10", releases=[draft]), ("v1.2.10", ""))
        with self.assertRaises(ValueError):
            self.decide("1.2.10", tag="v1.2.10")
        with self.assertRaises(ValueError):
            self.decide("1.2.10", releases=[dict(draft, draft=False)])


if __name__ == "__main__":
    unittest.main()
