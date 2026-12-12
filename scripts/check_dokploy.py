"""Validate important small-server deployment invariants without starting containers."""
import json
import os
import subprocess
from urllib.parse import urlparse
from pathlib import Path

root = Path(__file__).resolve().parents[1]
environment = {**os.environ, "APP_HOST": "tracelorn.example.invalid", "APP_ORIGIN": "https://tracelorn.example.invalid",
    "POSTGRES_PASSWORD": "preflight-database-password", "API_PROXY_SECRET": "preflight-proxy-secret-32-characters-long",
    "METRICS_TOKEN": "preflight-metrics-token-24-characters", "BACKEND_IMAGE": "tracelorn/backend:test",
    "MAINTENANCE_IMAGE": "tracelorn/maintenance:test", "FRONTEND_IMAGE": "tracelorn/frontend:test",
    "DEMO_MODE": "true", "NOTIFICATION_EMAIL_ENABLED": "false", "COMPOSE_PROFILES": "ai",
    "AI_ENABLED": "true", "AI_PROVIDER": "mock", "GROQ_API_KEY": "", "AI_RATE_LIMIT_POINTS": "2", "AI_DAILY_GENERATIONS": "20",
    "COMPOSE_PROJECT_NAME": "tracelorn-preflight", "DOKPLOY_NETWORK": "dokploy-network"}
command = ["docker", "compose", "-p", "tracelorn-preflight", "-f", str(root / "docker-compose.dokploy.yml"), "--profile", "ai", "--profile", "email", "config", "--format", "json"]
result = subprocess.run(command, cwd=root, env=environment, text=True, capture_output=True, check=True)
configuration = json.loads(result.stdout)
services = configuration["services"]
for name, service in services.items():
    assert not service.get("ports"), f"{name} publishes a host port"
    assert not service.get("build"), f"{name} builds on the hosting VM"
    assert int(service.get("mem_limit", 0)) > 0, f"{name} has no memory ceiling"
    assert float(service.get("cpus", 0)) > 0, f"{name} has no CPU ceiling"
    assert int(service.get("pids_limit", 0)) > 0, f"{name} has no process ceiling"
    assert service["logging"]["options"]["max-size"] == "5m", f"{name} has unbounded logging"
    assert all(mount["type"] == "volume" for mount in service.get("volumes", [])), f"{name} uses a host bind mount"
    assert not any("${" in key for key in service.get("labels", {})), "Traefik label interpolation failed"
    assert ("edge" in service["networks"]) == (name in ("api", "frontend")), f"Unexpected ingress access for {name}"

assert services["prepare"]["restart"] == "no"
assert services["api"]["depends_on"]["prepare"]["condition"] == "service_completed_successfully"
assert services["ai-worker"]["depends_on"]["prepare"]["condition"] == "service_completed_successfully"
assert services["worker"]["profiles"] == ["email"], "Idle email worker must be opt-in"
assert services["api"]["environment"]["QUEUE_WORKER_REQUIRED"] == "false"
assert services["ai-worker"]["profiles"] == ["ai"]
assert services["ai-worker"]["environment"]["AI_WORKER_CONCURRENCY"] == "1"
assert services["ai-worker"]["environment"]["AI_DAILY_GENERATIONS"] == "20"
assert int(services["api"]["environment"]["DB_POOL_MAX"]) <= 3
assert int(services["ai-worker"]["environment"]["DB_POOL_MAX"]) <= 2
redis = services["redis"]["command"]
assert redis[redis.index("--maxmemory-policy") + 1] == "noeviction"
assert redis[redis.index("--appendonly") + 1] == "yes"
assert redis[redis.index("--maxmemory") + 1] == "96mb"
labels = services["api"]["labels"]
prefix = "traefik.http.routers.tracelorn-preflight-socket"
assert "PathPrefix(`/socket.io`)" in labels[prefix + ".rule"]
assert labels[prefix + ".tls"] == "true"
assert labels[prefix + ".tls.certresolver"] == "letsencrypt"
assert services["frontend"]["environment"]["APP_ORIGIN"].startswith("https://")
assert not any("GROQ" in key or "OPENROUTER" in key or key.startswith("NEXT_PUBLIC_") for key in services["frontend"]["environment"])
for key in ("AI_PROVIDER", "AI_MODEL", "OPENROUTER_API_KEY", "OPENROUTER_MAX_PROMPT_PRICE", "OPENROUTER_MAX_COMPLETION_PRICE", "OPENROUTER_REASONING_EFFORT", "AI_GLOBAL_DAILY_GENERATIONS"):
    assert services["api"]["environment"][key] == services["ai-worker"]["environment"][key], f"API/worker mismatch: {key}"
assert urlparse(services["frontend"]["environment"]["API_INTERNAL_URL"]).hostname == "tracelorn-preflight-internal-api"
assert "tracelorn-preflight-internal-api" in services["api"]["networks"]["app"]["aliases"]
assert "tracelorn-preflight-db" in services["postgres"]["networks"]["app"]["aliases"]
assert "tracelorn-preflight-redis" in services["redis"]["networks"]["app"]["aliases"]
# Dokploy supplies -p itself. Verify Compose's project-name interpolation without
# an explicit COMPOSE_PROJECT_NAME variable as well as the env-file case above.
without_name = {key: value for key, value in environment.items() if key != "COMPOSE_PROJECT_NAME"}
alternate_command = [value if value != "tracelorn-preflight" else "another-project" for value in command]
alternate = json.loads(subprocess.run(alternate_command, cwd=root, env=without_name, text=True, capture_output=True, check=True).stdout)
assert urlparse(alternate["services"]["frontend"]["environment"]["API_INTERNAL_URL"]).hostname == "another-project-internal-api"
steady = ["postgres", "redis", "api", "frontend", "ai-worker"]
memory = sum(int(services[name]["mem_limit"]) for name in steady)
assert memory <= 2 * 1024**3, "Application budgets leave insufficient room for Dokploy on a small VM"
# The real-product template must compose into private workspaces with hosted AI,
# without exposing provider credentials to the frontend.
product_template = dict(line.split("=", 1) for line in (root / "docker/product.production.env.example").read_text().splitlines() if line and not line.startswith("#"))
product_configuration = json.loads(subprocess.run(command, cwd=root, env={**environment, **product_template}, text=True, capture_output=True, check=True).stdout)
product_services = product_configuration["services"]
assert product_services["api"]["environment"]["DEMO_MODE"] == "false"
assert product_services["prepare"]["environment"]["DEMO_MODE"] == "false"
assert product_services["api"]["environment"]["REGISTRATION_ENABLED"] == "false"
for name in ["api", "ai-worker"]:
    actual = product_services[name]["environment"]
    assert actual["AI_ENABLED"] == "true" and actual["AI_PROVIDER"] == "openrouter"
    assert actual["OPENROUTER_MAX_PROMPT_PRICE"] == "0" and actual["OPENROUTER_MAX_COMPLETION_PRICE"] == "0"
    assert actual["OPENROUTER_REASONING_EFFORT"] == "low"
assert "OPENROUTER_API_KEY" not in product_services["frontend"]["environment"]
assert product_services["frontend"]["environment"]["APP_ORIGIN"] == "https://app.your-domain.example"
print(json.dumps({"result": "passed", "steady_memory_budget_mib": memory // 1024**2,
    "services": steady, "host_ports": 0, "on_host_builds": 0, "optional_email_worker": True}))
