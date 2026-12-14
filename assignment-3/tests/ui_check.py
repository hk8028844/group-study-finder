"""Optional browser check (Playwright). Not needed to run the app; used here to test the UI and take the screenshots.

Usage (server running on :4000 with the built client, database freshly seeded with known demo passwords):
    python3 tests/ui_check.py http://localhost:4000 <demo-password> <admin-password>
"""
import sys
from playwright.sync_api import sync_playwright, expect

BASE, DEMO_PW, ADMIN_PW = sys.argv[1], sys.argv[2], sys.argv[3]
errors = []
SHOTS = "screenshots"


def ok(msg):
    print("PASS", msg)


def login(page, username, password):
    page.get_by_role("button", name="Log in or register").first.click()
    expect(page.locator("dialog[open]")).to_be_visible()
    page.fill("dialog input[name=username]", username)
    page.fill("dialog input[name=password]", password)
    page.locator("dialog button[type=submit]").click()


with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    page = ctx.new_page()
    page.set_default_timeout(8000)
    # "Failed to load resource" lines are the browser logging the 401/403/422 replies this script triggers on purpose.
    page.on("console", lambda m: errors.append(m.text) if m.type in ("error", "warning") and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    card = lambda title: page.locator(".group-card", has_text=title)

    # ---- loading state, then the six groups -------------------------------------------------
    def slow(route):
        page.wait_for_timeout(700)
        route.continue_()

    page.route("**/api/groups**", slow)
    page.goto(BASE + "/")
    expect(page.locator(".state-box.loading")).to_be_visible(); ok("loading state shown")
    page.screenshot(path=f"{SHOTS}/state-loading.png")
    expect(page.locator(".group-card")).to_have_count(6); ok("6 cards loaded")
    page.unroute("**/api/groups**")
    expect(page.locator("#summary")).to_contain_text("6 groups found, 19 seats open"); ok("summary text")
    expect(page.get_by_role("link", name="Admin summary")).to_have_count(0); ok("guest sees no admin link")

    # ---- search and filters (done by the API) -----------------------------------------------
    page.fill("#search", "revision"); expect(page.locator(".group-card")).to_have_count(2); ok("search filters")
    page.fill("#search", "zzzz")
    expect(page.locator(".empty-title")).to_have_text("No groups match your search."); ok("empty state")
    page.screenshot(path=f"{SHOTS}/state-empty.png")
    page.get_by_role("button", name="Clear filters").first.click(); expect(page.locator(".group-card")).to_have_count(6)
    page.select_option("#filter-day", "Tuesday"); expect(page.locator(".group-card")).to_have_count(3); ok("day filter")
    page.select_option("#filter-mode", "Online"); expect(page.locator(".empty-title")).to_be_visible()
    page.select_option("#filter-mode", ""); page.select_option("#filter-day", "")
    expect(page.locator(".group-card")).to_have_count(6)

    # ---- error state and retry ---------------------------------------------------------------
    page.route("**/api/groups**", lambda r: r.abort())
    page.fill("#search", "abc")
    expect(page.locator(".state-box.failed").first).to_be_visible(); ok("error state shown")
    page.screenshot(path=f"{SHOTS}/state-error.png")
    page.unroute("**/api/groups**")
    page.get_by_role("button", name="Try again").first.click()
    expect(page.locator(".state-box.failed")).to_have_count(0); ok("retry recovers")
    page.fill("#search", "")
    expect(page.locator(".group-card")).to_have_count(6)

    # ---- guest tries to join -> login dialog ------------------------------------------------
    card("JavaScript practice night").get_by_role("button", name="Join").click()
    expect(page.locator("dialog[open]")).to_be_visible(); ok("guest join opens login dialog")
    page.fill("dialog input[name=username]", "demo"); page.fill("dialog input[name=password]", "wrong-pass")
    page.locator("dialog button[type=submit]").click()
    expect(page.locator("dialog .message.error")).to_contain_text("Incorrect username or password"); ok("wrong password message")
    page.screenshot(path=f"{SHOTS}/login-dialog.png")
    page.fill("dialog input[name=password]", DEMO_PW)
    page.locator("dialog button[type=submit]").click()
    expect(page.locator(".account-status")).to_contain_text("Signed in as Demo Student"); ok("logged in")
    page.screenshot(path=f"{SHOTS}/logged-in-desktop.png", full_page=True)

    # ---- join, clash, leave ------------------------------------------------------------------
    card("Cloud project planning").get_by_role("button", name="Join").click()
    expect(page.locator("#summary")).to_contain_text("You have joined 1"); ok("join works, summary updates")
    expect(page.locator(".message.success")).to_contain_text("You joined")
    expect(card("Exam revision circle").get_by_role("button", name="Join")).to_be_disabled(); ok("clashing group disabled")
    expect(card("Exam revision circle")).to_contain_text("Overlaps with your group")
    expect(card("OS midterm prep").get_by_role("button", name="Full")).to_be_disabled(); ok("full group disabled")
    card("Cloud project planning").get_by_role("button", name="Leave").click()
    expect(card("Exam revision circle").get_by_role("button", name="Join")).to_be_enabled(); ok("leave frees the clash")

    # ---- create with a server-side error, then a good one -------------------------------------
    page.get_by_text("Can't find a group? Create one").click()
    page.fill("form.create-form input[name=course]", "cs 344")
    page.fill("form.create-form input[name=title]", "     x     ")
    page.select_option("form.create-form select[name=day]", "Monday")
    page.fill("form.create-form input[name=time]", "10:00")
    page.fill("form.create-form input[name=capacity]", "4")
    page.check("form.create-form input[value='On campus']")
    page.fill("form.create-form input[name=location]", "SEECS library, table 5")
    page.get_by_role("button", name="Create group").click()
    expect(page.locator("form.create-form .field-error").first).to_contain_text("5 to 60 characters"); ok("server validation shown next to the field")
    expect(page.locator("form.create-form input[name=title]")).to_have_attribute("aria-invalid", "true")
    expect(page.locator("form.create-form input[name=title]")).to_be_focused(); ok("focus moves to the bad field")
    page.screenshot(path=f"{SHOTS}/server-validation-error.png")
    page.fill("form.create-form input[name=title]", "Fetch and async practice")
    page.get_by_role("button", name="Create group").click()
    expect(page.locator(".message.success")).to_contain_text("Created"); ok("group created")
    expect(page.locator(".group-card")).to_have_count(7)
    expect(card("Fetch and async practice")).to_contain_text("You organise this group.")

    # ---- edit and delete ----------------------------------------------------------------------
    card("Fetch and async practice").get_by_role("button", name="Edit").click()
    expect(page.locator("#create-heading")).to_have_text("Edit your group")
    page.fill("form.create-form input[name=title]", "Fetch and async revision")
    page.get_by_role("button", name="Save changes").click()
    expect(card("Fetch and async revision")).to_be_visible(); ok("edit saved")
    card("Fetch and async revision").get_by_role("button", name="Delete").click()
    expect(page.locator("dialog[open]")).to_be_visible()
    page.screenshot(path=f"{SHOTS}/confirm-delete.png")
    page.get_by_role("button", name="Delete group").click()
    expect(page.locator(".group-card")).to_have_count(6); ok("delete after confirmation")

    # ---- the session ends while the page is open ----------------------------------------------------
    ctx.clear_cookies()
    card("JavaScript practice night").get_by_role("button", name="Join").click()
    expect(page.locator("dialog[open]")).to_contain_text("Your session has ended"); ok("expired session asks you to log in again")
    page.fill("dialog input[name=username]", "demo"); page.fill("dialog input[name=password]", DEMO_PW)
    page.locator("dialog button[type=submit]").click()
    expect(page.locator(".account-status")).to_contain_text("Signed in as Demo Student")

    # ---- other people's groups: no manage buttons for a student ---------------------------------
    expect(card("Web Engineering revision").get_by_role("button", name="Edit")).to_have_count(0); ok("no Edit on someone else's group")

    # ---- my schedule (new feature) --------------------------------------------------------------
    card("JavaScript practice night").get_by_role("button", name="Join").click()
    expect(page.locator(".message.success")).to_contain_text("You joined")
    card("Web Engineering revision").get_by_role("button", name="Join").click()
    expect(page.locator("#summary")).to_contain_text("You have joined 2")
    page.get_by_role("link", name="My schedule").click()
    expect(page.locator("#schedule-heading")).to_be_visible()
    expect(page.locator("#schedule-heading")).to_be_focused(); ok("focus moves to the page heading after navigating")
    expect(page).to_have_title("My schedule \u00b7 Study Group Finder"); ok("page title follows the route")
    expect(page.locator(".week-day")).to_have_count(7)
    expect(page.locator(".week-day", has_text="Tuesday")).to_contain_text("Web Engineering revision"); ok("schedule shows joined groups by day")
    expect(page.locator(".stat-tiles")).to_contain_text("2 h 30 min")
    expect(page.get_by_role("link", name="Add to my calendar (.ics)")).to_have_attribute("href", "/api/me/schedule.ics"); ok("calendar link")
    page.screenshot(path=f"{SHOTS}/schedule-desktop.png", full_page=True)

    # ---- details page ---------------------------------------------------------------------------
    page.locator(".session-title a", has_text="Web Engineering revision").click()
    expect(page.locator("#detail-heading")).to_have_text("Web Engineering revision")
    expect(page.locator(".members")).to_contain_text("Ayesha"); ok("details page")
    page.screenshot(path=f"{SHOTS}/details-desktop.png")

    # ---- admin pages hidden from students ---------------------------------------------------------
    expect(page.get_by_role("link", name="Admin summary")).to_have_count(0)
    page.goto(BASE + "/admin")
    expect(page.get_by_text("You do not have access to this page.")).to_be_visible(); ok("student cannot open the admin summary")

    # ---- logout, then admin ------------------------------------------------------------------------
    page.get_by_role("button", name="Log out").click()
    expect(page.locator(".account-status")).to_have_text("Browsing as a guest"); ok("logged out")
    page.get_by_role("link", name="My schedule").click()
    expect(page.get_by_text("Log in to see your schedule.")).to_be_visible(); ok("guest schedule prompt")
    page.goto(BASE + "/")
    login(page, "admin", ADMIN_PW)
    expect(page.locator(".account-status")).to_contain_text("Admin"); ok("admin logged in")
    expect(card("Web Engineering revision").get_by_role("button", name="Edit")).to_be_visible(); ok("admin can manage another person's group")
    expect(card("Web Engineering revision")).to_contain_text("You can manage this group as an admin.")
    page.get_by_role("link", name="Admin summary").click()
    expect(page.locator("#admin-heading")).to_be_visible()
    expect(page.locator("table tbody tr")).to_have_count(4); ok("admin summary by course")
    page.screenshot(path=f"{SHOTS}/admin-desktop.png", full_page=True)

    # ---- not found ------------------------------------------------------------------------------------
    page.goto(BASE + "/nothing-here")
    expect(page.get_by_text("That page does not exist.")).to_be_visible(); ok("404 page")
    page.goto(BASE + "/groups/not-an-id")
    expect(page.get_by_text("could not be loaded")).to_be_visible(); ok("bad group id handled")

    # ---- responsive layouts ------------------------------------------------------------------------------
    page.goto(BASE + "/")
    page.get_by_role("button", name="Log out").click()
    for name, width, height in [("mobile", 360, 780), ("tablet", 768, 1000), ("desktop", 1280, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        page.goto(BASE + "/")
        expect(page.locator(".group-card")).to_have_count(6)
        overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
        assert not overflow, f"horizontal scroll at {width}px"
        columns = page.evaluate("getComputedStyle(document.querySelector('.group-list')).gridTemplateColumns.split(' ').length")
        assert columns == {360: 1, 768: 2, 1280: 3}[width], f"{columns} columns at {width}px"
        page.screenshot(path=f"{SHOTS}/{name}.png", full_page=True)
        ok(f"{width}px layout: {columns} column(s), no horizontal scroll")

    # remembered filters (the only use of browser storage)
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(BASE + "/")
    page.check("#remember"); page.select_option("#filter-day", "Friday")
    page.reload()
    expect(page.locator("#filter-day")).to_have_value("Friday"); ok("remembered filters survive a reload")
    login(page, "demo", DEMO_PW)
    page.get_by_text("Can't find a group? Create one").click()
    page.fill("form.create-form input[name=course]", "MT 331"); page.fill("form.create-form input[name=title]", "Linear algebra help")
    page.select_option("form.create-form select[name=day]", "Saturday"); page.fill("form.create-form input[name=time]", "12:00")
    page.fill("form.create-form input[name=capacity]", "3"); page.check("form.create-form input[value='Online']")
    page.fill("form.create-form input[name=location]", "Zoom")
    page.get_by_role("button", name="Create group").click()
    expect(page.locator(".message.success")).to_contain_text("Created")
    page.reload()
    expect(page.locator("#filter-day")).to_have_value("Friday"); ok("creating a group does not wipe the saved filters")
    stored = page.evaluate("Object.keys(localStorage)")
    assert stored == ["studyGroupFinder.filterPreference"], stored
    ok("only the filter preference is in browser storage")

    browser.close()

if errors:
    print("CONSOLE ERRORS:", *errors, sep="\n  ")
    sys.exit(1)
print("\nAll browser checks passed, no console errors.")
