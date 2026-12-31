"""End-to-end checks using synthetic contents. Requires Playwright for Python."""

import json
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = sys.argv[1] if len(sys.argv) > 1 else (ROOT / "docs/index.html").as_uri()
SECRET = "private-string-that-must-disappear"


def usage(n):
    return {
        "input_tokens": 100 * n,
        "cached_input_tokens": 70 * n,
        "output_tokens": 20 * n,
        "reasoning_output_tokens": 5 * n,
        "total_tokens": 120 * n,
    }


def log():
    sample = {
        "type": "event_msg",
        "payload": {
            "type": "token_count",
            "info": {"total_token_usage": usage(1), "last_token_usage": usage(1)},
        },
    }
    rows = [
        {"type": "session_meta", "payload": {"cwd": SECRET, "id": SECRET}},
        {"type": "event_msg", "payload": {"type": "task_started", "turn_id": SECRET}},
        {"type": "event_msg", "payload": {"type": "user_message", "message": SECRET}},
        {"type": "response_item", "payload": {"content": SECRET}},
        sample,
        sample,
        {
            "type": "event_msg",
            "payload": {
                "type": "token_count",
                "info": {"total_token_usage": usage(2), "last_token_usage": usage(1)},
            },
        },
    ]
    return "\n".join(json.dumps(r) for r in rows).encode()


def load(page, name, data):
    page.locator("#file").set_input_files(
        {"name": name, "mimeType": "application/json", "buffer": data}
    )


def test(page):
    errors, requests = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "console", lambda m: errors.append(m.text[:150]) if m.type == "error" else None
    )
    page.goto(URL)
    expect(page.locator("#focus")).to_have_text("Turn 14")
    expect(page.locator("#chart .bar")).to_have_count(24)
    page.on(
        "request",
        lambda req: requests.append(req.url) if req.url.startswith("http") else None,
    )
    expect(page.locator("#cacheDrop")).to_contain_text("82.0 pp")
    expect(page.locator("#freshJump")).to_contain_text("+13,042")
    page.click("#cacheDrop")
    expect(page.locator("#focus")).to_have_text("Sample 50")
    expect(page.locator("#chart .bar[aria-pressed=true]")).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(page.locator("#focus")).to_have_text("Sample 49")
    page.click("#freshJump")
    expect(page.locator("#focus")).to_have_text("Sample 38")
    page.click("#turns")
    expect(page.locator("#focus")).to_have_text("Turn 14")
    page.click("#drill")
    expect(page.locator("#chart .bar")).to_have_count(3)
    page.click("#drill")
    expect(page.locator("#focus")).to_have_text("Turn 14")
    page.locator("#chart .bar").first.click()
    expect(page.locator("#focus")).to_have_text("Turn 1")
    page.locator("#chart .bar").first.press("ArrowRight")
    expect(page.locator("#focus")).to_have_text("Turn 2")
    page.check("#noCache")
    expect(page.locator("#cachedLegend")).to_be_hidden()
    page.click("#samples")
    page.click("#next")
    page.click("#turns")
    page.select_option("#sort", "time")
    page.click("#more")
    expect(page.locator("tbody tr")).to_have_count(24)
    page.click("#details")
    expect(page.locator("#content")).to_contain_text("Duplicate")
    page.click("#close")
    for width in [320, 390, 550, 760, 901, 1250]:
        page.set_viewport_size({"width": width, "height": 840})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
    page.click("#lang")
    expect(page.locator("h1")).to_have_text("会话概览")
    expect(page.locator("#cacheDrop")).to_contain_text("82.0 个百分点")
    page.click("#export")
    page.locator("#content summary").click()
    expect(page.locator("#content pre")).to_contain_text("记录 49 → 50")
    page.click("#close")
    page.click("#guide")
    expect(page.locator("#content")).to_contain_text("CODEX_HOME")
    page.click("#close")
    page.click("#lang")
    load(page, SECRET + ".jsonl", log())
    expect(page.locator("#source")).to_have_text("Local log")
    expect(page.locator("#metrics strong").first).to_have_text("240")
    expect(page.locator("#changes")).to_be_hidden()
    assert SECRET not in page.locator("body").inner_text()
    page.click("#export")
    for key in ["JSON", "CSV", "Markdown"]:
        with page.expect_download() as d:
            page.locator("#content button").filter(has_text=key).click()
        data = d.value.path().read_bytes()
        assert SECRET.encode() not in data
        if key == "JSON":
            exported = data
            assert len(json.loads(data)["rows"]) == 2
        elif key == "CSV":
            assert len(data.splitlines()) == 3
        else:
            assert b"No qualifying change" in data
            assert b"elapsed_seconds" not in data
    page.click("#close")
    page.click("#reset")
    expect(page.locator("#source")).to_have_text("Demo session")
    load(page, "report.json", exported)
    expect(page.locator("#source")).to_have_text("Saved report")
    expect(page.locator("#metrics strong").first).to_have_text("240")
    load(page, "empty.jsonl", b"no usage")
    expect(page.locator("#message")).to_contain_text("Previous view retained")
    expect(page.locator("#metrics strong").first).to_have_text("240")
    assert not requests, requests
    assert not errors, errors


def test_guide(page):
    for filename in ("index.html", "zh.html"):
        page.goto((ROOT / "docs/cache-drops" / filename).as_uri())
        expect(page.locator(".outcome")).to_contain_text("1,959")
        page.locator("button[data-case=jump]").press("Enter")
        expect(page.locator(".outcome")).to_contain_text("13,042")
        page.reload()
        expect(page.locator(".outcome")).to_contain_text("13,042")
        page.locator("button[data-case=drop]").click()
        expect(page.locator(".outcome")).to_contain_text("82.0")


if __name__ == "__main__":
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("PW_EXE"))
        test(b.new_page())
        if len(sys.argv) == 1:
            test_guide(b.new_page())
        b.close()
        print("Timeline browser checks passed")
