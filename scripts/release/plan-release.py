"""Decide whether a main push should publish, without modifying Git or GitHub."""
import argparse
import json
from pathlib import Path
import re
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def version(value):
    # 正式版本只接受三个非负整数，不允许前导零及版本后缀。
    if not isinstance(value, str) or not re.fullmatch(r"(?:0|[1-9][0-9]*).(?:0|[1-9][0-9]*).(?:0|[1-9][0-9]*)", value):
        raise ValueError(f"Invalid stable version: {value!r}")
    return tuple(map(int, value.split(".")))


def previous_version(before):
    if not before or set(before) == {"0"}:
        return None
    if not git("ls-tree", before, "--", "nsh.json"):
        return None
    return version(json.loads(git("show", f"{before}:nsh.json"))["version"])


def plan(candidate, before, releases):
    current = version(candidate)
    previous = previous_version(before)
    if previous is not None and current < previous:
        raise ValueError("Version decreased compared with the previous main tip")

    stable = []
    for item in releases:
        if item["draft"] or item["prerelease"]:
            continue
        tag = item["tag_name"]
        if not tag.startswith("v"):
            continue
        try:
            stable.append((version(tag[1:]), tag))
        except ValueError:
            continue

    tag = f"v{candidate}"
    base = ""
    if stable:
        latest, base = max(stable)
        if current < latest:
            raise ValueError(f"{tag} is older than published {base}")
        if current == latest:
            if previous != current and git("rev-parse", f"refs/tags/{tag}^{{commit}}") != git("rev-parse", "HEAD"):
                raise ValueError(f"Published {tag} points to a different commit")
            print(f"Skip: {tag} has already been published")
            return None

    if current == previous:
        print(f"Skip: version did not change; rerun the original workflow to retry {tag}")
        return None

    if git("tag", "--list", tag) and git("rev-parse", f"refs/tags/{tag}^{{commit}}") != git("rev-parse", "HEAD"):
        raise ValueError(f"Existing {tag} points to a different commit")
    if base:
        subprocess.run(["git", "merge-base", "--is-ancestor", f"refs/tags/{base}", "HEAD"], check=True)
    return tag, base


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before")
    parser.add_argument("--releases", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    config = json.loads(Path("nsh.json").read_text())
    releases = [item for page in json.loads(args.releases.read_text()) for item in page]
    try:
        result = plan(config["version"], args.before, releases)
    except (ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Release check failed: {error}\n")
    with args.output.open("a") as output:
        if result is None:
            output.write("publish=false\n")
        else:
            tag, base = result
            output.write(f"publish=true\ntag={tag}\nbase={base}\nversion={config['version']}\n")


if __name__ == "__main__":
    main()
