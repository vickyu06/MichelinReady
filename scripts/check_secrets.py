"""Redacted credential checks for the Git index or all fetched history. Standard library only."""
import re
import subprocess
import sys

patterns = {
    "credential prefix": rb"(?:sb_secret_|sk-|gh[pousr]_|github_pat_|AIza|GOCSPX-|AKIA|adaption[_-])[A-Za-z0-9_.-]{14,}",
    "private key": rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",
    "embedded password": rb"(?i)(?:https?|postgres(?:ql)?)://[^\s/:]+:[^\s@/]{6,}@",
    "token": rb"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
    "literal secret": rb"""(?i)(?:api[_-]?key|client[_-]?secret|service[_-]?role[_-]?key|password|access[_-]?token)["']?\s*[:=]\s*["'][A-Za-z0-9_.+/=-]{16,}["']""",
    "environment secret": rb"""(?im)^\s*(?:export\s+)?(?:ADAPTION_API_KEY|GEMINI_API_KEY|SUPABASE_SECRET_KEY|GOOGLE_CLIENT_SECRET|SUPABASE_SERVICE_ROLE_KEY)\s*=\s*[A-Za-z0-9_.+/=-]{16,}\s*$""",
}
rules = [(label, re.compile(pattern)) for label, pattern in patterns.items()]


def git(*args):
    return subprocess.check_output(["git", *args])


def scan(data, oid):
    found = False
    for label, pattern in rules:
        if pattern.search(data):
            print(f"Potential {label} in Git object {oid[:12].decode()}. Value withheld.")
            found = True
    return found


def main():
    if sys.argv[1:] == ["--history"]:
        ids = {line.split()[0] for line in git("rev-list", "--objects", "--all", "HEAD").splitlines()}
    elif not sys.argv[1:]:
        ids = {line.split()[1] for line in git("ls-files", "--stage", "-z").split(b"\0") if line}
    else:
        raise SystemExit("Usage: python3 scripts/check_secrets.py [--history]")
    count = failures = 0
    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        for oid in ids:
            proc.stdin.write(oid + b"\n")
            proc.stdin.flush()
            _, kind, size = proc.stdout.readline().split()
            data = proc.stdout.read(int(size))
            if proc.stdout.read(1) != b"\n":
                raise RuntimeError("Incomplete Git object")
            if kind in (b"blob", b"commit"):
                failures += scan(data, oid)
                count += 1
        proc.stdin.close()
    print(f"Checked {count} Git objects. Flagged {failures}.")
    return int(bool(failures or proc.returncode or not count))


if __name__ == "__main__":
    sys.exit(main())
