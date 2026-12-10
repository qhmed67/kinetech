#!/usr/bin/env python3
"""Safety gate: prove a preview deployment is wired to the TEST project
and NOT to production, before k6 is allowed to touch it.

Checks (booleans only, no values printed):
  - supabase-config.js on the preview host contains the TEST ref
  - it does NOT contain the production ref
  - signin.html on the preview carries the Turnstile widget

Usage: python3 verify-preview.py <preview-url> <test-ref> <prod-ref>
Exit 0 = safe to load-test. Anything else = stop.
"""
import sys, urllib.request

def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            return r.read().decode(errors="ignore")
    except Exception as e:
        print(f"FETCH_FAIL {url}: {type(e).__name__}")
        return ""

def main():
    preview, test_ref, prod_ref = sys.argv[1], sys.argv[2].rstrip("/"), sys.argv[3]
    preview = preview.rstrip("/")
    cfg = fetch(f"{preview}/supabase-config.js")
    page = fetch(f"{preview}/signin.html")
    checks = {
        "config_has_test_ref": test_ref in cfg,
        "config_lacks_prod_ref": prod_ref not in cfg,
        "signin_has_turnstile": "turnstileBox" in page,
    }
    for name, ok in checks.items():
        print(f"{name}: {'PASS' if ok else 'FAIL'}")
    if all(checks.values()):
        print("PREVIEW_SAFE")
        return
    print("PREVIEW_UNSAFE — aborting before any load test")
    sys.exit(1)

if __name__ == "__main__":
    main()
