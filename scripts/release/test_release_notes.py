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
SHA = "abc1234" + "0" * 33
OTHER_SHA = "def5678" + "0" * 33
RECORDS = [(SHA, "fix(diff): 修复预览", "恢复预览位置"),
           (OTHER_SHA, "fix(diff): 修复滚动", "恢复预览滚动位置")]
SUMMARY = json.dumps({"问题修复": [{"module": "差异查看", "summary": "修复预览位置和滚动恢复。",
                                 "ids": [1, 2]}]}, ensure_ascii=False)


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

    def test_request_and_separate_outputs(self):
        app, github = self.generate()
        self.assertEqual(app, "## 问题修复\n\n- 差异查看 · 修复预览位置和滚动恢复。\n")
        self.assertIn(f"[{SHA[:8]}](https://github.com/example/zars/commit/{SHA})", github)
        self.assertIn(f"[{OTHER_SHA[:8]}](https://github.com/example/zars/commit/{OTHER_SHA})", github)
        self.assertNotIn(SHA[:8], app)
        self.connection.assert_called_once_with("api.deepseek.com", timeout=60)
        method, path, raw, headers = self.http.request.call_args.args
        self.assertEqual((method, path), ("POST", "/chat/completions"))
        self.assertEqual(headers["Authorization"], "Bearer test-secret")
        data = json.loads(raw)
        self.assertEqual(data["model"], "deepseek-flash")
        self.assertEqual(data["response_format"], {"type": "json_object"})
        user = json.loads(data["messages"][1]["content"])
        self.assertEqual(user["items"], [
            {"id": i, "subject": title, "body": body}
            for i, (_, title, body) in enumerate(RECORDS, 1)
        ])
        self.assertNotIn("max_items", user)
        self.assertNotIn(b"test-secret", raw)

    def test_input_filter_preserves_duplicate_titles(self):
        records = RECORDS + [(SHA, RECORDS[0][1], ""),
            (SHA, "user@example.invalid", ""),
            (SHA, "fix: 更新工具", "token=private\nhttps://example.com\n说明\n    code\n```\nsecret"),
            (SHA, "t" * 500, "x" * 500)]
        items = notes.inputs(records)
        self.assertEqual(len(items), 5)
        self.assertEqual(items[2]["subject"], RECORDS[0][1])
        self.assertEqual(items[3]["body"], "说明")
        self.assertEqual(items[4]["subject"], "t" * 500)
        self.assertEqual(items[4]["body"], "x" * 500)

    def test_offline_and_empty(self):
        app, github = self.generate("")
        self.assertNotIn(SHA[:8], app)
        self.assertIn(f"/commit/{SHA}", github)
        self.assertEqual(notes.generate([], CONFIG, "", "key"), ("Zars 1.2.0\n",) * 2)
        self.connection.assert_not_called()

    def test_retries(self):
        for failure in [TimeoutError(), response(429), response(503)]:
            with self.subTest(failure=failure):
                self.http.reset_mock()
                self.http.getresponse.side_effect = [failure, response()]
                self.assertIn("## 问题修复", self.generate()[0])
                self.assertEqual(self.http.request.call_count, 2)

    def test_failures_do_not_leak(self):
        cases = [
            ([response(401)], "HTTP 401, attempt 1"),
            ([response(429), response(429)], "HTTP 429, attempt 2"),
            ([TimeoutError("test-secret")] * 2, "request timed out"),
            ([OSError("test-secret")] * 2, "network error"),
            ([response(finish="length")], "finish_reason=length"),
            ([response(finish="test-secret")], "finish_reason=unknown"),
        ]
        for failures, reason in cases:
            with self.subTest(reason=reason):
                self.http.getresponse.side_effect = failures
                log = StringIO()
                with redirect_stderr(log):
                    app, github = self.generate()
                self.assertIn(reason, log.getvalue())
                self.assertNotIn("test-secret", log.getvalue())
                self.assertNotIn(SHA[:8], app)
                self.assertIn(f"/commit/{SHA}", github)

    def test_successful_content_is_used_without_validation(self):
        content = "模型返回的内容\n保留第二行和 https://example.com"
        self.http.getresponse.return_value = response(content=content)
        app, github = self.generate()
        self.assertEqual(app, content + "\n")
        self.assertEqual(github, app)

        structured = json.dumps({"自定义分类": [
            {"module": "Git", "summary": "保留 " + "长" * 500, "ids": [1, 999]},
        ]}, ensure_ascii=False)
        self.http.getresponse.return_value = response(content=structured)
        app, github = self.generate()
        self.assertIn("自定义分类", app)
        self.assertIn("长" * 500, app)
        self.assertIn(f"/commit/{SHA}", github)
        self.assertNotIn(f"/commit/{OTHER_SHA}", github)

    def test_internal_changes_and_shared_commit(self):
        self.http.getresponse.return_value = response(content="{}")
        self.assertEqual(self.generate(), ("Zars 1.2.0\n",) * 2)
        content = json.dumps({"新增功能": [
            {"module": "Git", "summary": "新增分支入口。", "ids": [1]},
            {"module": "差异查看", "summary": "新增预览入口。", "ids": [1]},
        ]})
        entries = notes.render(content, {1: [SHA]})
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]["shas"], entries[1]["shas"])

    def test_identical_summaries_are_preserved(self):
        items = [{"module": "Git", "summary": "修复列表刷新。", "ids": [i]} for i in (1, 2)]
        entries = notes.render(json.dumps({"问题修复": items}), {1: [SHA], 2: [OTHER_SHA]})
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]["shas"], [SHA])
        self.assertEqual(entries[1]["shas"], [OTHER_SHA])

    def test_many_entries_are_not_truncated(self):
        items = [{"module": "分支管理", "summary": f"修复问题 {i}。", "ids": [i]}
                 for i in range(1, 31)]
        entries = notes.render(json.dumps({"问题修复": items}), {i: [SHA] for i in range(1, 31)})
        self.assertEqual(len(entries), 30)
        self.assertEqual(notes.format_notes(entries).count("- "), 30)

    def test_batch_merge_preserves_original_commits(self):
        records = [(f"{i:040x}", f"fix: 修复问题 {i}", "") for i in range(1, 84)]
        calls = []

        def summarize(key, context, sources):
            items = context["items"]
            calls.append(items)
            result = {"问题修复": [{"module": "分支管理", "summary": "修复分支问题。",
                                   "ids": [item["id"] for item in items]}]}
            return notes.render(json.dumps(result), sources)

        with patch.object(notes, "summarize", side_effect=summarize):
            app, github = notes.generate(records, CONFIG, "", "key")
        self.assertEqual(len(calls), 4)
        self.assertTrue(any("section" in item for item in calls[-1]))
        self.assertEqual(app.count("- "), 1)
        self.assertNotIn("/commit/", app)
        for sha, _, _ in records:
            self.assertIn(f"/commit/{sha}", github)

    def test_git_range_and_outputs(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
            "DEEPSEEK_API_KEY": "test-secret",
        }):
            original = Path.cwd()
            os.chdir(folder)

            def git(*args):
                return subprocess.check_output(["git", "-c", "user.name=Fixture",
                    "-c", "user.email=fixture@example.invalid", *args], text=True).strip()

            try:
                git("init", "-q")
                Path("nsh.json").write_text(json.dumps(CONFIG))
                git("add", "nsh.json")
                git("commit", "-qm", "initial")
                git("tag", "v1.1.0")
                for _, title, body in RECORDS:
                    git("commit", "--allow-empty", "-qm", title, "-m", body)
                args = ["notes", "--output", "app.md", "--github-output", "github.md", "--base", "v1.1.0"]
                with patch.object(sys, "argv", args):
                    notes.main()
                app = Path("app.md").read_text()
                github = Path("github.md").read_text()
                self.assertNotIn("/commit/", app)
                self.assertIn(f"/commit/{git('rev-parse', 'HEAD')}", github)
                self.assertIn("https://github.com/example/zars/compare/v1.1.0...v1.2.0", github)
                self.assertNotIn("initial", github)
                self.assertEqual(len(notes.history("v1.1.0", "HEAD")[0][0]), 40)
                with patch.object(sys, "argv", args + ["--offline"]):
                    notes.main()
                self.assertNotIn("/commit/", Path("app.md").read_text())
                self.assertIn("/commit/", Path("github.md").read_text())
            finally:
                os.chdir(original)


if __name__ == "__main__":
    unittest.main()
