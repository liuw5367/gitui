import type { mergeScroll } from "../diff/mergeScroll";
import { cleanup, effect, Image, openUrl, Scroll, signal } from "nsh";
import { TextView, type TextViewRef } from "nsh/base";
import { Git } from "../../git/executor";
import { images, imagePath, type Target } from "../../git/media";
import { Label } from "../Controls";

export function markdownPath(path: string) {
  return (
    path.includes(".") &&
    ["md", "markdown", "mdown", "mkd", "mdx"].includes(path.split(".").pop()!.toLowerCase())
  );
}
// 先解码，再按仓库内路径处理链接。绝对路径、协议、仓库外路径和 Git 元数据均不允许。
export function relativePath(file: string, href: string) {
  let path: string;
  try {
    path = decodeURIComponent(href.split("#")[0].split("?")[0]);
  } catch {
    return;
  }
  if (
    !path ||
    path.startsWith("/") ||
    path.includes(":") ||
    path.includes("\\") ||
    path.includes("\0")
  )
    return;
  const parts = file.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part.toLowerCase() === ".git") return;
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/") || undefined;
}
// 同一文档内串行解码插图，防止含大量图片的 README 同时创建大量系统进程。
function imageQueue() {
  let tail = Promise.resolve();
  return (task: () => Promise<void>) => {
    tail = tail.then(task).catch(() => {});
  };
}
function Illustration(p: {
  queue: ReturnType<typeof imageQueue>;
  root: string;
  source: Target;
  url: string;
  alt: string;
}) {
  const picture = signal("");
  effect(() => {
    const path = relativePath(p.source.path, p.url);
    picture.set("");
    if (!path || !imagePath(path) || (!p.source.ref && p.source.oid)) return;
    const git = new Git(p.root);
    let active = true;
    const target = { path, ref: p.source.ref, label: p.source.label };
    p.queue(async () => {
      if (!active) return;
      const data = await images(git, [target], -1);
      if (active) picture.set(data?.media?.[0]?.src ?? "");
    });
    return () => {
      active = false;
      git.cancel();
    };
  });
  return (
    <If when={picture()} else={<Label text={p.alt || p.url} tone="muted" />}>
      {(src) => <Image src={src()} style={{ width: "100%", height: 160, objectFit: "contain" }} />}
    </If>
  );
}
export function Markdown(p: {
  root: string;
  source: Target;
  text: string;
  open?: (path: string) => void;
  position?: { readerY?: number };
  linked?: ReturnType<typeof mergeScroll>;
}) {
  const queue = imageQueue();
  const position = p.position;
  const linked = p.linked;

  // 原生 Scroll 初次布局可能尚未滚动，先把可滚范围交给同步器。
  let viewport = 0,
    content = 0,
    readerY = position?.readerY ?? 0;
  function measure() {
    if (viewport && content)
      linked?.scroll(1, {
        offset: { x: 0, y: readerY },
        size: { width: 0, height: viewport },
        contentSize: { width: 0, height: content },
      });
  }
  let ref: TextViewRef | undefined;
  cleanup(() => {
    linked?.detach(1);
    ref = undefined;
  });
  const body = signal(p.text);
  effect(() => {
    const next = p.text;
    const timer = setTimeout(() => body.set(next), 200);
    return () => clearTimeout(timer);
  });
  function follow(url: string) {
    if (url.startsWith("https://")) {
      void openUrl(url).catch(() => {});
      return;
    }
    if (url.startsWith("#")) {
      let name: string;
      try {
        name = decodeURIComponent(url.slice(1)).split("-").join(" ").toLowerCase();
      } catch {
        return;
      }
      const plain = TextView.plainText(TextView.parse(body(), { html: false }));
      const start = plain.toLowerCase().indexOf(name);
      if (start >= 0 && name) ref?.revealRange({ start, end: start + name.length });
      return;
    }
    const path = relativePath(p.source.path, url);
    if (path) p.open?.(path);
  }
  return (
    <Scroll
      class="flex-1"
      testID="markdown-preview"
      onLayout={(e) => {
        viewport = e.bounds.size.height;
        measure();
      }}
      onScrollDragStart={() => linked?.claim(1)}
      onWheel={() => linked?.claim(1)}
      onMouseMove={(e) => {
        if (e.pressedButton) linked?.claim(1);
      }}
      onFocusIn={() => linked?.claim(1)}
      onKeyDown={() => linked?.claim(1)}
      ref={(node) => {
        linked?.attach(1, { setScrollOffset: ({ y }) => node.scrollTo({ y, animated: false }) });
        if (position?.readerY) node.scrollTo({ y: position.readerY, animated: false });
      }}
      onScroll={(e) => {
        readerY = e.offset.y;
        if (position) position.readerY = readerY;
        linked?.scroll(1, e);
      }}
    >
      <TextView
        testID="markdown-body"
        onLayout={(e) => {
          content = e.bounds.size.height;
          measure();
        }}
        class="p-4"
        ref={(node) => {
          ref = node;
        }}
        markdown={body()}
        selectable
        options={{ html: false }}
        links="report"
        onLinkPress={(e) => follow(e.url)}
        renderImage={(item) => (
          <Illustration
            queue={queue}
            root={p.root}
            source={p.source}
            url={item.src}
            alt={item.alt ?? ""}
          />
        )}
      />
    </Scroll>
  );
}
