"""Check the free hosting profile, optionally inspecting locally packaged archives."""
import argparse
import json
from pathlib import Path
import tomllib
import zipfile

root = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bundles", type=Path, help="Optional Netlify packager output directory")
    args = parser.parse_args()
    config = tomllib.loads((root / "netlify.toml").read_text())
    build = config["build"]
    assert build["base"] == "frontend"
    assert (root / build["base"] / build["functions"]).resolve() == root / "backend/netlify/functions"
    assert build["environment"]["NODE_VERSION"] == "22"
    assert build["environment"]["NEXT_PUBLIC_UPDATE_MODE"] == "polling"
    assert build["environment"]["NEXT_PUBLIC_REALTIME_ENABLED"] == "false"
    for name in [None, "api", "process-jobs"]:
        settings = config["functions"] if name is None else config["functions"][name]
        assert "!../**/.env" in settings["included_files"]
        assert "!../**/.env.*" in settings["included_files"]
    assert "../backend/node_modules/bcrypt/prebuilds/linux-*/**" in config["functions"]["api"]["included_files"]
    for context in ["deploy-preview", "branch-deploy"]:
        assert "exit 1" in config["context"][context]["command"]
    jobs = (root / "backend/netlify/functions/process-jobs.mjs").read_text()
    assert "background: true" in jobs and "validJobSecret" in jobs
    maintenance = (root / "backend/netlify/functions/maintenance.mjs").read_text()
    assert '"*/30 * * * *"' in maintenance
    assert "prisma" not in maintenance
    assert "context?.deploy?.context" in (root / "backend/netlify/lib/production.mjs").read_text()
    assert '"/_api/*"' in (root / "backend/netlify/functions/api.mjs").read_text()
    result = {"configuration": "passed"}
    if args.bundles:
        manifest = json.loads((args.bundles / "manifest.json").read_text())
        functions = {f["name"]: f for f in manifest["functions"]}
        assert set(functions) == {"api", "process-jobs", "maintenance"}
        assert functions["process-jobs"]["invocationMode"] == "background"
        assert functions["maintenance"]["schedule"] == "*/30 * * * *"
        assert any(route["pattern"] == "/_api/*" for route in functions["api"]["routes"])
        archives = {}
        for name in functions:
            with zipfile.ZipFile(args.bundles / f"{name}.zip") as archive:
                names = archive.namelist()
                assert not any(Path(n).name.startswith(".env") for n in names), "Secret environment file traced into archive"
                if name != "maintenance":
                    assert any(".prisma/client/" in n for n in names), "Missing generated Prisma client"
                if name == "api":
                    assert any("bcrypt" in n and "linux-x64" in n for n in names), "Missing Linux bcrypt binary"
                archives[name] = {"files": len(names), "bytes": (args.bundles / f"{name}.zip").stat().st_size, "environment_files": 0}
        result["archives"] = archives
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
