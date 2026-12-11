"""Check local resource enforcement and non-destructive database preparation."""
import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import urlparse

parser = argparse.ArgumentParser()
parser.add_argument("--env-file")
parser.add_argument("--report")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
compose = ["docker", "compose"]
if args.env_file:
    compose += ["--env-file", str(Path(args.env_file).resolve())]
compose += ["-f", str(root / "docker-compose.dokploy.yml"), "-f", str(root / "docker-compose.dokploy.local.yml")]


def run(command):
    result = subprocess.run(command, cwd=root, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(f"Local verification command failed: {result.stderr[-1500:]}")
    return result.stdout.strip()


config = json.loads(run(compose + ["config", "--format", "json"]))
services = config["services"]
assert urlparse(services["frontend"]["environment"]["APP_ORIGIN"]).hostname in ("localhost", "127.0.0.1"), "Use only a dedicated localhost verification stack"
assert services["api"]["environment"]["AI_PROVIDER"] == "mock", "This check is for mock verification only"
pg = services["postgres"]["environment"]
query = '''SELECT md5(jsonb_build_object(
  'users', (SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id) FROM "User" u),
  'workspaces', (SELECT jsonb_agg(to_jsonb(w) ORDER BY w.id) FROM "Workspace" w),
  'members', (SELECT jsonb_agg(to_jsonb(m) ORDER BY m."workspaceId", m."userId") FROM "WorkspaceMember" m),
  'incidents', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM "Incident" i),
  'comments', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM "IncidentComment" c),
  'events', (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM "IncidentEvent" e),
  'explanations', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM "IncidentExplanation" a)
)::text)'''
sql = compose + ["exec", "-T", "postgres", "psql", "-U", pg["POSTGRES_USER"], "-d", pg["POSTGRES_DB"], "-Atc", query]
before = run(sql)
run(compose + ["run", "--rm", "--no-deps", "prepare"])
assert run(sql) == before, "Preparation changed existing incident data or saved explanations"

ids = run(compose + ["ps", "-aq"]).splitlines()
containers = json.loads(run(["docker", "inspect", *ids]))
limits = {}
running_ids = []
for item in containers:
    service = item["Config"]["Labels"]["com.docker.compose.service"]
    state = item["State"]
    assert not state["OOMKilled"], f"{service} was killed for exceeding memory"
    assert item["RestartCount"] == 0, f"{service} restarted during verification"
    if service == "prepare":
        assert state["Status"] == "exited" and state["ExitCode"] == 0
        continue
    assert state["Running"], f"{service} is not running"
    running_ids.append(item["Id"])
    assert state.get("Health", {}).get("Status", "healthy") == "healthy", f"{service} is unhealthy"
    host = item["HostConfig"]
    assert host["Memory"] > 0 and host["NanoCpus"] > 0 and host["PidsLimit"] > 0
    limits[service] = {"memory_mib": host["Memory"] // 1024**2, "cpu_limit": host["NanoCpus"] / 1_000_000_000}

assert "worker" not in limits, "An idle email worker was started in the public-demo profile"
assert {"api", "frontend", "postgres", "redis", "ai-worker"}.issubset(limits), "A required verification service is missing"
report = {"result": "passed", "preparation_preserved_existing_data": True, "oom_kills": 0, "restarts": 0,
    "limits": limits, "snapshot": run(["docker", "stats", "--no-stream", "--format", "{{.Name}} {{.MemUsage}}", *running_ids]).splitlines()}
if args.report:
    target = Path(args.report)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report, indent=2))
