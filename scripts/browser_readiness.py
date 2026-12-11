"""Wait for the actual ingress and BFF before starting a browser journey."""
import time


def wait_for_app(request, base, expected_demo=None, timeout=30):
    deadline = time.monotonic() + timeout
    last_state = "no response"
    while time.monotonic() < deadline:
        config = None
        try:
            landing = request.get(base + "/", timeout=2000)
            last_state = f"landing HTTP {landing.status}"
            if landing.status == 200 and "text/html" in landing.headers.get("content-type", "") and "Tracelorn" in landing.text():
                response = request.get(base + "/api/v1/auth/config", timeout=2000)
                last_state = f"configuration HTTP {response.status}"
                if response.status == 200:
                    candidate = response.json()
                    if isinstance(candidate, dict) and isinstance(candidate.get("demoEnabled"), bool) and isinstance(candidate.get("registrationEnabled"), bool):
                        config = candidate
        except Exception as error:
            # No request headers, credentials or response bodies in diagnostics.
            last_state = type(error).__name__
        if config is not None:
            if expected_demo is not None and config["demoEnabled"] != expected_demo:
                raise AssertionError("The running app has the wrong demo/product mode for this journey.")
            return config
        time.sleep(0.25)
    raise TimeoutError(f"The app ingress/BFF did not become ready: {last_state}")
