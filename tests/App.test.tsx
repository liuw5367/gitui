import { appName } from "../src/appInfo";
import { expect, open, test } from "nsh/test";

test("desktop entry", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 1160, height: 740 });
  await app.press("Switch repository");
  await app.press("reader-web");
  expect(app.texts()).toContain("main");
});

test("Gallery opens independently", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 1100, height: 720 });
  await app.keyboard.press("mod+shift+d");
  await app.wait(240);
  expect(app.window("gallery").state()?.visible).toBe(true);
  await app.window("gallery").pressClose();
});

test("feedback shows success, warning and error in both appearances", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./GalleryPreview.tsx", {
      platform: "macos",
      width: 850,
      height: 640,
      colorScheme,
    });
    await app.press("Feedback");
    await app.waitFor("Notifications");
    for (const [button, message] of [
      ["Success", "Fetch succeeded"],
      ["Warning", "No changes to stash"],
      ["Error", "Could not copy"],
    ]) {
      const before = app.count(message);
      await app.press(button);
      await app.waitUntil(() => app.count(message) > before);
      expect(app.texts()).toContain(message);
      // 默认通知不显示关闭按钮，下一条消息会更新同一条通知。
      expect(app.count("Dismiss")).toBe(0);
    }
  }
});

test("branch navigation preserves the branch tab", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 820, height: 540 });
  expect(app.texts()).toContain("Unstaged");
  await app.press("Branches");
  await app.press("feature/search");
  expect(app.texts()).toContain("Remotes");
  await app.press("Commit");
  expect(app.texts()).toContain("Changed files");
  await app.press("Changes");
  expect(app.texts()).toContain("Staged");
});

test("history opens the first diff and restores the workspace", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 1100, height: 720 });
  await app.press("Restore workspace state on launch");
  expect(app.texts()).toContain("Changed files");
  expect(app.texts()).toContain("src/workspace.ts");
  await app.press("Switch to split diff");
  await app.waitFor("Switch to unified diff");
  await app.press("Maximize");
  await app.press("Restore");
  await app.press("Close diff");
  await app.press("Changes");
  await app.press("App.tsx");
  expect(app.texts()).toContain("src/App.tsx");
});

test("copy the selected SHA and file path", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 1100, height: 720 });
  await app.press("Keep search results in sync");
  await app.press("Copy Commit Hash");
  expect(app.clipboard()).toBe("ea9c26e".padEnd(40, "0"));
  await app.press("Copy path: src/workspace.ts");
  await app.waitUntil(() => app.clipboard() === "src/workspace.ts");
  expect(app.texts().includes("Copied to clipboard")).toBe(false);
  expect(app.clipboard()).toBe("src/workspace.ts");
});

test("repository switches keep only independent input drafts", async () => {
  const app = await open("./Preview.tsx", { platform: "macos", width: 940, height: 600 });
  await app.type("Draft", "draft one");
  await app.press("Switch repository");
  await app.press("Mirage");
  expect(app.value("Draft")).toBe("");
  await app.press("Switch repository");
  await app.press("gitui");
  expect(app.value("Draft")).toBe("draft one");
});

test("commit message input preserves multiline text and external updates", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 940, height: 600 });
  await app.press("Commit Editor");
  const body = "fix: title\n\nFirst line\nSecond line\n";
  await app.press("Clear");
  await app.type("Example draft", body);
  expect(app.value("Example draft")).toBe(body);
  await app.press("Template");
  await app.waitUntil(() => app.value("Example draft") === "feat: \n\nDetails\n");
});

test("Welcome and invalid path", async () => {
  const app = await open("./DesktopPreview.tsx", {
    platform: "macos",
    width: 920,
    height: 600,
    storage: {},
  });
  await app.waitFor("Repository path");
  expect(app.texts()).toContain(appName);
  await app.type("Repository path", "/missing-gitui-test");
  await app.press("Open");
  await app.waitUntil(() => app.texts().some((t) => t.includes("Error")));
  expect(app.texts()).toContain("Open Repository…");
});

test("Gallery file statistics and tree controls", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    reducedMotion: true,
    width: 850,
    height: 640,
  });
  await app.press("File Tree");
  await app.waitUntil(() => app.texts().includes("+36"));
  await app.press("Include group:Changes");
  await app.press("Collapse all");
  expect(app.texts().includes("Sidebar.tsx")).toBe(false);
  await app.press("Expand all");
  await app.press("File view");
  await app.chooseMenuItem("List");
  await app.waitUntil(() => app.texts().includes("Sidebar.tsx"));
});

test("Gallery controls and Git details share desktop components", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 640 });
  await app.press("Commit changes");
  expect(app.texts()).toContain("Committed");
  await app.press("Refresh");
  expect(app.texts()).toContain("Refreshed");
  expect(app.texts()).toContain("No files");
  await app.type("Gallery search", "App.tsx");
  await app.waitFor("No matching files");
  expect(app.value("Gallery search")).toBe("App.tsx");
  await app.press("Git details");
  await app.waitUntil(() => app.texts().includes("1a527a90"));
  expect(app.texts()).toContain("+30");
  expect(app.texts()).toContain("−45");
  expect(app.texts()).toContain("头像.png");
});

test("repository picker caps scanned fallback but not search results", async () => {
  const repositories = Array.from({ length: 12 }, (_, i) => "/fixture/scan-" + (i + 10));
  const app = await open("./DesktopPreview.tsx", {
    platform: "macos",
    width: 920,
    height: 600,
    storage: {
      "gitui.settings.1": JSON.stringify({ repositories }),
    },
  });
  await app.waitFor("Scanned repositories");
  expect(app.texts()).toContain("scan-19");
  expect(app.texts()).not.toContain("scan-20");
  await app.type("Repository path", "scan-");
  await app.waitFor("scan-21");
  expect(app.texts()).toContain("scan-20");
});

test("startup page chooses welcome explicitly or falls back after an unavailable repository", async () => {
  for (const startupPage of ["Welcome", "Repository"]) {
    const app = await open("./DesktopPreview.tsx", {
      platform: "macos",
      storage: {
        "gitui.settings.1": JSON.stringify({ startupPage }),
        "recent.v1": JSON.stringify(["/fixture/no-such-repository"]),
      },
    });
    await app.waitFor("Welcome title bar");
    expect(app.texts()).toContain("Recent repositories");
    expect(app.count("Repository path")).toBe(1);
  }
});

test("Gallery checkboxes have compact labels and native mixed state", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 700 });
  const state = () => app.accessibility("Select all")?.checked;
  expect(state()).toBe("mixed");
  await app.press("Select all");
  expect(state()).toBe("true");
  await app.press("Select all");
  expect(state()).toBe("false");
  await app.press("Tracked");
  expect(state()).toBe("mixed");
  const a = app.layout("Select all")!,
    b = app.layout("Tracked")!;
  expect(a.height < 24 && b.x - a.x - a.width >= 10).toBe(true);
});

test("Gallery exposes live controls and disabled examples", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 850, height: 740 });
  await app.press("Control states");
  await app.waitFor("Default wrap");
  expect(app.enabled("Scan")).toBe(false);
  expect(app.enabled("Check for updates")).toBe(false);
  expect(app.enabled("Disabled wrap")).toBe(false);
  await app.press("Default wrap");
  await app.press("Default select");
  await app.press("release");
  await app.waitUntil(() => app.texts().includes("release"));
});

test("Updates shows the project license and links to the release repository", async () => {
  const app = await open("./DesktopPreview.tsx", { platform: "macos", width: 850, height: 640 });
  await app.press("Settings");
  await app.press("Updates");
  expect(app.texts()).toContain("Branch with clarity.");
  expect(app.texts()).toContain("License · MIT");
  await app.press("View licenses");
  await app.waitFor("Hide licenses");
  expect(app.texts().some((text) => text.startsWith("MIT License"))).toBe(true);
  await app.press("Hide licenses");
  expect(app.count("id:license-notices")).toBe(0);
  await app.press("liuw5367/gitui");
  expect(app.openedUrls()).toContain("https://github.com/liuw5367/gitui");
});

test("settings opens in an independent window and closes cleanly", async () => {
  const app = await open("./DesktopPreview.tsx", {
    platform: "macos",
    width: 1100,
    height: 720,
    storage: {},
  });
  await app.waitFor("Repository path");
  await app.press("Settings");
  await app.waitUntil(() => app.windowIds().includes("settings"));
  expect(app.window("settings").state()?.visible).toBe(true);
  await app.press("Close");
  await app.waitUntil(() => !app.windowIds().includes("settings"));
  expect(app.window("main").state()?.visible).toBe(true);
});

test("document mode icons remain compact and operable in both appearances", async () => {
  for (const colorScheme of ["light", "dark"] as const) {
    const app = await open("./GalleryPreview.tsx", {
      platform: "macos",
      width: 820,
      height: 760,
      colorScheme,
    });
    for (const label of ["Code", "Split", "Preview"]) {
      const button = app.layout(label)!;
      expect(button.width <= 32).toBe(true);
      await app.press(label);
    }
  }
});

test("replacing feedback runs only the current action once", async () => {
  const app = await open("./NotificationPreview.tsx", {
    platform: "macos",
    width: 640,
    height: 480,
  });
  await app.press("First");
  await app.waitFor("old");
  await app.press("Second");
  await app.waitFor("new");
  await app.press("Retry");
  await app.waitUntil(() => !app.count("Retry"));
  expect(app.texts()).toContain("Result: new");
});

test("dialog escape cancels and enter confirms", async () => {
  const app = await open("./GalleryPreview.tsx", {
    platform: "macos",
    width: 640,
    height: 480,
  });
  await app.press("Open stash dialog");
  await app.waitFor("Example stash message");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.count("Example stash message"));
  expect(app.texts()).not.toContain("Stash pressed");
  await app.press("Open stash dialog");
  await app.waitFor("Example stash message");
  await app.keyboard.press("enter");
  await app.waitFor("Stash pressed");
});

test("Gallery date range and manual history dates share values", async () => {
  const app = await open("./GalleryPreview.tsx", { platform: "macos", width: 980, height: 760 });
  await app.press("DatePicker & Calendar");
  await app.waitFor("Example single date");
  await app.waitFor("Example date range");
  await app.press("Type dates");
  expect(app.value("Since date")).toBe("2026-12-10");
  expect(app.value("Until date")).toBe("2026-12-20");
  await app.press("Any date");
  await app.waitFor("Commit date range");
  await app.press("30 days");
  await app.waitFor("Since date");
  expect(app.value("Until date")).toBe("");
});
