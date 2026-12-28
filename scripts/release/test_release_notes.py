"""Offline release-note checks. No real API key, network or release required."""
from contextlib import redirect_stderr
from io import StringIO
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

import release_notes as notes


CONFIG = {"name": "Zars", "version": "1.2.0", "updater": {"github": "example/zars"}}
RECORDS = [("abc1234", "fix(diff): 修复预览", "恢复预览位置")]
SUMMARY = '{"问题修复":["修复预览位置。"]}'


def response(status=200, content=SUMMARY, finish="stop"):
    result = Mock(status=status)
    result.read.return_value = json.dumps({"choices": [
        {"finish_reason": finish, "message": {"content": content}},
    ]}).encode()
    return result


class Summary(unittest.TestCase):
    def setUp(self):
        network = patch.object(notes.http.client, "HTTPSConnection")
        self.connection = network.start()
        self.addCleanup(network.stop)
        sleep = patch.object(notes.time, "sleep")
        sleep.start()
        self.addCleanup(sleep.stop)
        self.http = self.connection.return_value
        self.http.getresponse.return_value = response()

    def generate(self, key="test-secret"):
        return notes.generate(RECORDS, CONFIG, "v1.1.0", key)

    def test_request(self):
        self.assertEqual(self.generate(), "## 问题修复\n\n- 修复预览位置。\n")
        self.connection.assert_called_once_with("api.deepseek.com", timeout=60)
        method, path, raw, headers = self.http.request.call_args.args
        self.assertEqual((method, path), ("POST", "/chat/completions"))
        self.assertEqual(headers["Authorization"], "Bearer test-secret")
        data = json.loads(raw)
        self.assertEqual(data["model"], "deepseek-flash")
        self.assertEqual(data["thinking"], {"type": "disabled"})
        self.assertEqual(data["response_format"], {"type": "json_object"})
        user = json.loads(data["messages"][1]["content"])
        self.assertEqual(user["commits"], [{"subject": RECORDS[0][1], "body": RECORDS[0][2]}])
        self.assertNotIn(b"test-secret", raw)

    def test_input(self):
        records = RECORDS * 2 + [
            ("def", "user@example.invalid", ""),
            ("ghi", "fix: 更新工具", "token=private\nhttps://example.com\n说明\n    code\n```\nsecret"),
            ("xyz", "fix: 修复登录", "x" * 500),
        ]
        items = notes.inputs(records)
        self.assertEqual(len(items), 3)
        self.assertEqual(items[1]["body"], "说明")
        self.assertEqual(len(items[2]["body"]), 320)

    def test_offline(self):
        self.assertEqual(self.generate(""), "- fix(diff): 修复预览 (abc1234)\n")
        self.assertEqual(notes.generate([], CONFIG, "", "key"), "Zars 1.2.0\n")
        self.connection.assert_not_called()

    def test_oversized_history_stays_local(self):
        records = [(str(i), str(i) + "改" * 230, "") for i in range(300)]
        with redirect_stderr(StringIO()):
            fallback = notes.generate(records, CONFIG, "", "test-secret")
        self.assertEqual(len(fallback.splitlines()), 300)
        self.connection.assert_not_called()

    def test_retries(self):
        for failure in [TimeoutError(), response(429), response(503)]:
            with self.subTest(failure=failure):
                self.http.reset_mock()
                self.http.getresponse.side_effect = [failure, response()]
                self.assertIn("## 问题修复", self.generate())
                self.assertEqual(self.http.request.call_count, 2)

    def test_failures_do_not_leak(self):
        for failures in [[response(401)], [response(402)], [response(307)],
                         [response(500), response(500)], [TimeoutError("test-secret")] * 2,
                         [response(finish="length")], [response(content="test-secret")]]:
            self.http.reset_mock()
            self.http.getresponse.side_effect = failures
            log = StringIO()
            with redirect_stderr(log):
                self.assertEqual(self.generate(), "- fix(diff): 修复预览 (abc1234)\n")
            self.assertIn("::warning::", log.getvalue())
            self.assertNotIn("test-secret", log.getvalue())
            self.assertEqual(self.http.request.call_count, len(failures))

    def test_failure_reasons_are_logged(self):
        cases = [
            ([response(401)], "HTTP 401, attempt 1"),
            ([response(429), response(429)], "HTTP 429, attempt 2"),
            ([TimeoutError("test-secret")] * 2, "request timed out, TimeoutError, attempt 2"),
            ([OSError("test-secret")] * 2, "network error, OSError, attempt 2"),
            ([response(finish="length")], "incomplete generation, finish_reason=length"),
            ([response(finish="test-secret")], "incomplete generation, finish_reason=unknown"),
            ([response(content="test-secret")], "invalid JSON"),
            ([response(content='{"其他":["test-secret"]}')], "invalid release note"),
        ]
        for failures, reason in cases:
            with self.subTest(reason=reason):
                self.http.getresponse.side_effect = failures
                log = StringIO()
                with redirect_stderr(log):
                    self.assertIn("abc1234", self.generate())
                self.assertIn(reason, log.getvalue())
                self.assertNotIn("test-secret", log.getvalue())

    def test_output_validation(self):
        for raw in ["{}", "null", '{"其他":[]}', '{"错误":["异常"]}', '{"其他":"文本"}',
                    '{"其他":["链接 https://example.com"]}',
                    '{"其他":["示例 <script>"]}', '{"其他":["标题\\n## 其他"]}']:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                notes.render(raw)
        self.assertEqual(notes.render('{"其他":["条目","条目"]}'), "## 其他\n\n- 条目\n")

    def test_all_valid_entries_are_used(self):
        items = [f"修复问题 {index}。" for index in range(16)]
        result = notes.render(json.dumps({"问题修复": items}, ensure_ascii=False))
        self.assertEqual(result, "## 问题修复\n\n" + "\n".join("- " + item for item in items) + "\n")

    def test_git_range_and_outputs(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
            "DEEPSEEK_API_KEY": "test-secret",
        }):
            original = Path.cwd()
            os.chdir(folder)
            def git(*args):
                return subprocess.check_output(["git", "-c", "user.name=Fixture",
                    "-c", "user.email=fixture@example.invalid", *args], text=True)
            try:
                git("init", "-q")
                Path("nsh.json").write_text(json.dumps(CONFIG))
                git("add", "nsh.json")
                git("commit", "-qm", "initial")
                git("tag", "v1.1.0")
                git("commit", "--allow-empty", "-qm", RECORDS[0][1], "-m", RECORDS[0][2])
                args = ["notes", "--output", "app.md", "--github-output", "github.md"]
                with patch.object(sys, "argv", args + ["--base", "v1.1.0"]):
                    notes.main()
                app = Path("app.md").read_text()
                github = Path("github.md").read_text()
                self.assertIn("## 问题修复", app)
                self.assertNotIn("compare", app)
                self.assertIn("https://github.com/example/zars/compare/v1.1.0...v1.2.0", github)
                self.assertTrue(github.startswith(app))
                self.http.request.assert_called_once()
                self.assertNotIn(b"initial", self.http.request.call_args.args[2])
                with patch.object(sys, "argv", args + ["--offline"]):
                    notes.main()
                self.assertEqual(Path("app.md").read_text(), git("log", "--format=- %s (%h)"))
                self.assertEqual(Path("app.md").read_bytes(), Path("github.md").read_bytes())
            finally:
                os.chdir(original)


if __name__ == "__main__":
    unittest.main()
