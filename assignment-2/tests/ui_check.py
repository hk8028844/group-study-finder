"""Optional browser check (Playwright). Not needed to run the app; used here to test the UI and make screenshots.
Usage: python3 tests/ui_check.py http://127.0.0.1:8000 <demo-password>"""
import sys, json
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1]; PW = sys.argv[2]
errors = []
def ok(msg): print("PASS", msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    # "Failed to load resource" lines are the browser logging the 401/422/aborted requests this script triggers on purpose.
    page.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    def slow(route):
        page.wait_for_timeout(700); route.continue_()
    page.route("**/api/groups.php?*", slow)
    page.goto(BASE + "/index.html")
    expect(page.locator(".state-box.loading")).to_be_visible(); ok("loading state shown")
    page.screenshot(path="screenshots/state-loading.png")
    expect(page.locator(".group-card")).to_have_count(6); ok("6 cards loaded")
    page.unroute("**/api/groups.php?*")
    expect(page.locator("#summary")).to_contain_text("6 groups found")

    page.fill("#search", "revision"); expect(page.locator(".group-card")).to_have_count(2); ok("search filters via server")
    page.fill("#search", "zzzz"); expect(page.locator(".empty-title")).to_have_text("No groups match your search."); ok("empty state")
    page.screenshot(path="screenshots/state-empty.png")
    page.click("button[data-action=clear]"); expect(page.locator(".group-card")).to_have_count(6)
    page.select_option("#filter-day", "Tuesday"); expect(page.locator(".group-card")).to_have_count(3); ok("day filter")
    page.select_option("#filter-day", "")
    expect(page.locator(".group-card")).to_have_count(6)

    page.locator(".group-card").nth(0).locator("button.primary-action").click()
    expect(page.locator("#auth-dialog")).to_be_visible(); ok("guest join opens login dialog")
    page.fill("#auth-username", "demo"); page.fill("#auth-password", "wrong-pass")
    page.click("#auth-submit"); expect(page.locator("#auth-error")).to_contain_text("Incorrect username or password"); ok("wrong password message")
    page.screenshot(path="screenshots/login-dialog.png")
    page.fill("#auth-password", PW); page.click("#auth-submit")
    expect(page.locator("#account")).to_contain_text("Signed in as Demo Student"); ok("login works")

    card = lambda t: page.locator(".group-card").filter(has=page.get_by_role("heading", name=t, exact=True))
    card("Cloud project planning").locator("button.primary-action").click()
    expect(page.locator("#message")).to_contain_text('You joined "Cloud project planning"'); ok("join success message")
    expect(card("Cloud project planning").locator("button.primary-action")).to_have_text("Leave")
    expect(card("Exam revision circle").locator("button.primary-action")).to_be_disabled()
    expect(card("Exam revision circle")).to_contain_text("Overlaps with your group"); ok("clash shown + join disabled")
    expect(card("OS midterm prep").locator("button.primary-action")).to_have_text("Full"); ok("full group disabled")

    page.click("#create-panel summary")
    page.fill("#new-course", "cs 220"); page.fill("#new-title", "     x     ")
    page.select_option("#new-day", "Saturday"); page.fill("#new-time", "10:00")
    page.fill("#new-capacity", "4"); page.check("input[name=mode][value='On campus']"); page.fill("#new-location", "<b>Library</b>")
    page.click("#create-submit")
    expect(page.locator("#create-message")).to_contain_text("title must be 5 to 60"); ok("server validation error shown (browser allowed it)")
    expect(page.locator("#new-title")).to_have_attribute("aria-invalid", "true")
    page.screenshot(path="screenshots/server-validation-error.png")
    page.fill("#new-title", "Data structures drill"); page.click("#create-submit")
    expect(page.locator("#message")).to_contain_text('Created "Data structures drill"'); ok("create success")
    mine = card("Data structures drill")
    expect(mine).to_contain_text("<b>Library</b>"); ok("markup in location is shown as text, not rendered")
    expect(mine).to_contain_text("CS 220")

    mine.locator("button[data-action=edit]").click()
    expect(page.locator("#create-heading")).to_have_text("Edit your group")
    page.fill("#new-title", "Data structures finals"); page.click("#create-submit")
    expect(page.locator("#message")).to_contain_text('Saved your changes to "Data structures finals"'); ok("edit saved")
    page.screenshot(path="screenshots/logged-in-desktop.png", full_page=True)

    expect(card("Web Engineering revision").locator("button[data-action=edit]")).to_have_count(0); ok("no Edit button on someone else's group")

    card("Data structures finals").locator("button[data-action=delete]").click()
    expect(page.locator("#confirm-dialog")).to_be_visible(); page.screenshot(path="screenshots/confirm-delete.png")
    page.click("button[value=cancel]"); expect(card("Data structures finals")).to_have_count(1); ok("delete cancelled")
    card("Data structures finals").locator("button[data-action=delete]").click(); page.click("#confirm-ok")
    expect(card("Data structures finals")).to_have_count(0); ok("delete confirmed")

    card("Cloud project planning").locator("button.primary-action").click()
    expect(page.locator("#message")).to_contain_text("You left")
    card("Cloud project planning").locator("button.primary-action").click()
    expect(page.locator("#message")).to_contain_text("You joined")
    page.reload(); expect(page.locator("#account")).to_contain_text("Signed in as Demo Student")
    expect(card("Cloud project planning").locator("button.primary-action")).to_have_text("Leave"); ok("state persists after reload (session + database)")

    page.check("#remember"); page.select_option("#filter-mode", "Online")
    stored = page.evaluate("localStorage.getItem('studyGroupFinder.filterPreference')")
    assert json.loads(stored) == {"remember": True, "course": "", "day": "", "mode": "Online"}, stored
    page.reload(); expect(page.locator("#filter-mode")).to_have_value("Online"); expect(page.locator(".group-card")).to_have_count(2); ok("filter preference remembered (non-sensitive only)")
    page.select_option("#filter-mode", ""); page.uncheck("#remember")
    assert page.evaluate("localStorage.getItem('studyGroupFinder.filterPreference')") is None; ok("preference removed when unchecked")

    page.click("button[data-action=logout]")
    expect(page.locator("#account")).to_contain_text("Browsing as a guest"); ok("logout")

    state = {"fail": True}
    def handler(r):
        r.abort() if state["fail"] else r.continue_()
    page.route("**/api/groups.php?*", handler)
    page.reload()
    expect(page.locator(".state-box.failed")).to_contain_text("Could not reach the server"); ok("error state shown")
    page.screenshot(path="screenshots/state-error.png")
    state["fail"] = False; page.click("button[data-action=retry]")
    expect(page.locator(".group-card")).to_have_count(6); ok("retry recovers")
    page.unroute("**/api/groups.php?*")

    for name, w, h in [("mobile", 360, 800), ("tablet", 768, 1000), ("desktop", 1280, 900)]:
        page.set_viewport_size({"width": w, "height": h}); page.goto(BASE + "/index.html")
        expect(page.locator(".group-card")).to_have_count(6)
        assert not page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"), f"horizontal scroll at {w}px"
        page.screenshot(path=f"screenshots/{name}.png", full_page=True)
    ok("no horizontal overflow at 360/768/1280; screenshots saved")

    page.goto(BASE + "/group.php?id=1"); expect(page.locator("h1")).to_have_text("Web Engineering revision"); ok("group.php renders")
    b.close()

print("console/page errors:", errors if errors else "none")
sys.exit(1 if errors else 0)
