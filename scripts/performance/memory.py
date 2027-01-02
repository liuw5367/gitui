"""独立打包探针。只在临时副本插入计数器与关窗计时器，正式包不包含测试代码或文件权限。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import argparse
import struct
import zlib
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe_paths import GIT, NSH, ROOT, SYSTEM_PATH, TEMP

parser=argparse.ArgumentParser()
mode=parser.add_mutually_exclusive_group()
mode.add_argument("--images",action="store_true")
mode.add_argument("--cycles",type=int,default=10)
parser.add_argument("--welcome",action="store_true")
parser.add_argument("--no-history",action="store_true")
parser.add_argument("--no-graph",action="store_true")
parser.add_argument("--no-timeline",action="store_true")
scenario=parser.add_mutually_exclusive_group()
scenario.add_argument("--sidebar",type=int,choices=[50,100,500,1000,2000,10000,50000],help="exercise sidebar tabs and file tree")
scenario.add_argument("--repositories",action="store_true",help="alternate two repositories")
scenario.add_argument("--commits",action="store_true",help="select successive commits and wait for each diff")
scenario.add_argument("--filters",action="store_true",help="open and close the actual history filters")
scenario.add_argument("--toggle-list",action="store_true",help="remount only the history list in one window")
scenario.add_argument("--surface",choices=["editor","merge","diff"],help="repeat opening native file views")
scenario.add_argument("--idle",action="store_true",help="sample the same open window every four seconds")
parser.add_argument("--regions",action="store_true",help="sample vmmap on first, middle and last rounds")
parser.add_argument("--no-details",action="store_true",help="skip the commit sidebar while loading the same data")
parser.add_argument("--timeline-only",action="store_true",help="omit both commit sidebar and preview panel")
parser.add_argument("--no-diff-view",action="store_true",help="read patches but omit the native DiffView")
parser.add_argument("--simple-list",action="store_true")
host=parser.add_mutually_exclusive_group()
host.add_argument("--runner",type=Path,help="copy an existing local application executable into the temporary probe")
host.add_argument("--linked",action="store_true",help="compatibility flag: nsh-ui always requires the Rust toolchain")
parser.add_argument("--surface-lines",type=int,default=500,choices=[500,10000,30000],help="unchanged lines per large file surface")
parser.add_argument("--editor-control",choices=["plain","hidden"],help="compare editor with highlighting or native view removed")
parser.add_argument("--history-size",type=int,default=3000,choices=[3000,100000])
parser.add_argument("--image-count",type=int,default=10,choices=[10,50,100])
parser.add_argument("--untracked",action="store_true",help="use actual untracked files for sidebar measurements")
args=parser.parse_args()
if args.untracked and not args.sidebar: parser.error("--untracked requires --sidebar")
if (args.no_diff_view or args.no_details or args.timeline_only) and not args.commits: parser.error("panel controls require --commits")
if (args.repositories or args.commits) and (args.images or args.no_history or args.welcome or (args.commits and args.no_timeline)): parser.error("requires repository history")
if args.images and (args.idle or args.toggle_list or args.filters or args.welcome or args.no_history): parser.error("choose one scenario")
if (args.toggle_list or args.filters) and (args.simple_list or args.welcome or args.no_history or args.no_timeline): parser.error("toggle requires history")
if args.sidebar and (args.images or args.no_history or args.welcome): parser.error("sidebar requires repository history")
if args.editor_control and args.surface!="editor": parser.error("editor control requires --surface editor")
if args.surface and (args.images or args.welcome or args.no_history): parser.error("surface requires history")
same_window=bool(args.surface) or bool(args.sidebar) or args.repositories or args.commits or args.idle or args.toggle_list or args.filters
if args.cycles<1:
    parser.error("--cycles must be positive")
images=args.images
cycles=1 if images else args.cycles

os.chdir(ROOT)
with tempfile.TemporaryDirectory(dir=TEMP, prefix="gitui-perf-") as directory:
    root=Path(directory)
    repo=root/"sample"
    repo.mkdir()
    env=dict(os.environ, GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1",
             PATH=SYSTEM_PATH,GIT_ALLOW_PROTOCOL="file")
    def git(*args, data=None):
        subprocess.run([GIT,*args],input=data,cwd=repo,env=env,text=True,check=True)
    git("init","-qb","main")
    def history():
        for i in range(args.history_size):
            message=f"Revision {i}"
            change=f"M 100644 inline sample.txt\ndata {len(message)}\n{message}\n" if args.commits else ""
            if args.sidebar and i==args.history_size-1-int(args.untracked):
                # 索引记录这些文件，工作区保持为空，同时得到等量已跟踪删除和提交变更。
                change="".join(f"M 100644 inline src/group{n//100}/nested/sample{n}.ts\ndata 1\nx\n" for n in range(args.sidebar))
            if args.untracked and i==args.history_size-1: change="deleteall\n"
            yield f"commit refs/heads/main\ncommitter Test <probe@example.invalid> {1650000000+i} +0000\ndata {len(message)}\n{message}\n{change}\n"
        yield "done\n"
    git("fast-import","--quiet",data="".join(history()))
    if args.sidebar: git("read-tree","HEAD")
    if args.untracked:
        for n in range(args.sidebar):
            path=repo/f"src/group{n//100}/nested/sample{n}.ts"
            if n%100==0: path.parent.mkdir(parents=True)
            path.write_text("untracked\n")
    if args.surface:
        git("config","user.name","Probe")
        git("config","user.email","probe@example.invalid")
        target=repo/"sample0.ts"
        # 三种视图使用同样长度的真实上下文，保留合并双方的公共尾部。
        suffix="".join(f"// sample {i}\n" for i in range(args.surface_lines))
        for i in range(12):
            (repo/f"sample{i}.ts").write_text("const base = 1;\n"+suffix)
        git("add",".")
        git("commit","-qm","base")
        if args.surface=="merge":
            git("switch","-qc","other")
            target.write_text("const other = 2;\n"+suffix)
            git("commit","-qam","other")
            git("switch","-q","main")
            target.write_text("const main = 3;\n"+suffix)
            git("commit","-qam","main")
            merge=subprocess.run([GIT,"merge","other"],cwd=repo,env=env)
            assert merge.returncode==1 and "<<<<<<<" in target.read_text()
        else:
            for path in repo.glob("*.ts"):
                path.write_text(path.read_text().replace("base","changed"))
    if images:
        # 每侧使用不同颜色，防止解码缓存把全部测试样本视为同一张图。
        def png(n):
            def chunk(kind,data):
                return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
            rows=(b"\0"+bytes([n,100,150])*3200)*2000
            return (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",3200,2000,8,2,0,0,0))+
                    chunk(b"IDAT",zlib.compress(rows))+chunk(b"IEND",b""))
        for i in range(args.image_count):
            (repo/f"sample{i}.png").write_bytes(png(i))
        git("add",".")
        # 默认 Changelists 比较 HEAD 与工作区，初始图片必须进入 HEAD 才会读取两侧。
        git("-c","user.name=Probe","-c","user.email=probe@example.invalid","commit","-qm","Original images")
        for i in range(args.image_count):
            (repo/f"sample{i}.png").write_bytes(png(i+args.image_count))
    app=root/"probe"
    shutil.copytree("src",app/"src")
    shutil.copytree("licenses",app/"licenses")
    shutil.copytree(Path(".")/"ext", app/"ext", ignore=shutil.ignore_patterns("target"))
    for name in ["App.tsx","theme.json", "nsh.lock","icon.png","tsconfig.json","LICENSE","THIRD_PARTY_NOTICES.md"]:
        shutil.copy(name,app/name)
    config=json.loads(Path("nsh.json").read_text())
    config.update(name="GitUIMemory",id="dev.gitui.memoryprobe."+str(os.getpid()))
    config["capabilities"]["application"]=True
    config["capabilities"]["fs"]={"write":[directory]}
    if args.regions: config["capabilities"]["fs"]["read"]=[directory]
    def inject(name, old, new):
        file=app/name
        content=file.read_text()
        assert old in content, (name,old)
        file.write_text(content.replace(old,new,1))
    # 探针使用独立应用 ID 的 NSH 存储，避免访问真实应用的配置目录。
    inject("src/settings/storage.ts","let testStorage: typeof LegacyStorage | undefined;","let testStorage: typeof LegacyStorage | undefined = LegacyStorage;")
    # 此探针需要关窗后继续采样宿主，正式应用最后一个窗口关闭即退出。
    inject("App.tsx",'Application.setQuitMode("lastWindowClosed");','Application.setQuitMode("explicit");')
    # 性能测试不访问 GitHub。
    inject("src/repository/Browser.tsx","if (alive) void checkOnLaunch","if (false) void checkOnLaunch")
    # 设置页从 updater 读取仓库名，保留元数据。上面已禁用启动检查。
    (app/"nsh.json").write_text(json.dumps(config))
    if args.simple_list:
        path="src/repository/Timeline.tsx"
        source=(app/path).read_text()
        start=source.index("{(c, index) => (",source.index("<List"))
        inject(path,source[start:source.index("</List>",start)],'{c => <View style={{height:layout.historyRow}}><Label text={c().title}/></View>}')
    if args.no_graph: inject("src/repository/Timeline.tsx","const showGraph = () =>","const showGraph = () => false &&")
    if args.no_timeline:
        inject("src/repository/Viewer.tsx","<Timeline w={p.w} />","<View />")
    if args.no_history:
        inject("src/repository/workbench.ts","    if (full) {\n      const top = this.historyTop;", "    if (false) {\n      const top = this.historyTop;")
    inject("src/repository/Browser.tsx","recent().catch",'Promise.resolve([]).catch' if args.welcome else f'Promise.resolve(["{repo}"]).catch')
    # 在释放点只保留计数，避免探针本身持有工作台。累计值能发现切库时的残留。
    inject("src/repository/Workspace.tsx","cleanup(() => w.dispose());", """cleanup(() => {
      w.dispose();
      live.commits = w.history().length;
      const preview = w.preview();
      live.retained += w.editorTabs().length + w.editorLocations.size + w.fileDrafts.size
        + w.mergeDrafts.size + w.workViews.size + w.expandedFolders().size
        + w.resolvedFiles().size + w.operations().length + w.fileNavigationOrder().length
        + w.files().length + w.workingFiles().length + w.detail().files.length
        + Number(!!w.revealChange() || !!w.otherDiff() || !!w.stagingDiff())
        + Number(!!preview.media || !!preview.patch || !!preview.text || !!preview.conflict);
    });""")
    inject("src/repository/Workspace.tsx","  w.refresh();", """  w.refresh();
  live.sessions++;
  cleanup(()=>{live.sessions--;});
  effect(()=>{live.commits=w.history().length;});""")
    inject("src/repository/Workspace.tsx","import { Recovery }",'import { live } from "../../probe";\nimport { Recovery }')
    (app/"probe.ts").write_text("export const live={sessions:0,commits:0,retained:0};")
    # 在临时副本统计实际启动的 Git 命令，避免低频进程采样漏掉短命令。
    inject("probe.ts","sessions:0","gitStarted:0,gitActive:0,sessions:0")
    inject("probe.ts","sessions:0","menuBuilds:0,sessions:0")
    inject("src/settings/menu.ts","import { menuItems", 'import { live } from "../../probe";\nimport { menuItems')
    inject("src/settings/menu.ts","    Menu.setApplicationMenu([","    live.menuBuilds++; Menu.setApplicationMenu([")
    executor="src/git/executor.ts"
    inject(executor,'import { run, spawn }','import { live } from "../../probe";\nimport { run, spawn }')
    inject(executor,"      const stop = () => child.kill();", """      if(executable==="git"){live.gitStarted++;live.gitActive++;}
      const stop = () => child.kill();""")
    inject(executor,'child.on("exit", (e) => {','child.on("exit", (e) => { if(executable==="git") live.gitActive--;')
    if not args.simple_list and not args.no_timeline:
        timeline="src/repository/Timeline.tsx"
        inject("probe.ts","sessions:0","rows:0,created:0,sessions:0")
        inject(timeline,"import { t }",'import { live } from "../../probe";\nimport { t }')
        # 只匹配历史列表的行函数，避免容器嵌套调整导致计数器失效。
        source=(app/timeline).read_text()
        start=source.index("{(c, index) => (",source.index('testID="history-list"'))
        end=source.index("</List>",start)
        row=source[start:end].strip()
        assert row.endswith(")}") and row.count("{(c, index) => (")==1
        inject(timeline,row,"{(c, index) => { live.created++; live.rows++; cleanup(()=>{live.rows--;}); return ("+row[len("{(c, index) => ("):-2]+"); }}")
    inject("App.tsx","import { Feedback }",'import { live } from "./probe";\nimport { writeFile } from "fs/promises";\nimport { Feedback }')
    inject("App.tsx",'  keymap.bind("mod+shift+d"', '''  let round=0;
  const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
  async function cycle() {
    await wait(1800);
    for (round=0;round<CYCLES;round++) {
      await writeFile("ROOT/open"+round,JSON.stringify(live));
      await wait(600);
      Window.get("main")?.close();
      await wait(1700);
      await writeFile("ROOT/closed"+round,JSON.stringify({...live,open:visible()}));
      if (round+1<CYCLES) {
        for (let i=0;i<100 && !visible();i++) await wait(100);
        await wait(1500);
      }
    }
    await wait(800);
    Application.quit();
  }
  void cycle();
  keymap.bind("mod+shift+d"'''.replace('ROOT',directory).replace('CYCLES',str(cycles)))
    samples=sorted({0,cycles//2,cycles-1}) if args.regions else []
    if samples:
        # 采样完成后再改变窗口状态，避免 heap 和 vmmap 读到不同场景或进程已退出。
        inject("App.tsx","import { writeFile }","import { writeFile, stat }")
        for point in (["open","closed"] if same_window else ["closed"]):
            marker=next(line for line in (app/"App.tsx").read_text().splitlines() if "await writeFile" in line and "/"+point in line)
            inject("App.tsx",marker,marker+"""
          if (SAMPLES.includes(round)) {
            for (let n=0;n<300;n++) {
              try { await stat("ROOT/resumePOINT"+round); break; }
              catch { await wait(100); }
            }
          }""".replace("POINT",point).replace("SAMPLES",json.dumps(samples)).replace("ROOT",directory))
    if args.no_details or args.timeline_only:
        inject("src/repository/Panel.tsx","<Details w={w} gutter={gutter} />","<View />")
        inject("src/repository/Panel.tsx",'const commit = () => w.tab()','const commit = () => false && w.tab()')
    if args.timeline_only:
        workspace="src/repository/Workspace.tsx"
        inject(workspace,'import { Viewer } from "./Viewer";','import { Timeline } from "./Timeline";')
        inject(workspace,"<Viewer w={p.w} />","<Timeline w={p.w} />")
    if args.no_diff_view:
        path="src/repository/Viewer.tsx"
        source=(app/path).read_text()
        start=source.index("<DiffView\n")
        end=source.index("/>",start)+2
        inject(path,source[start:end],'<View class="flex-1"/>')
    if args.repositories:
        other=root/"other"
        shutil.copytree(repo,other)
        browser="src/repository/Browser.tsx"
        inject("probe.ts","sessions:0","mounted:0,activate:async (_path:string)=>{},root:'',sessions:0")
        inject(browser,"import { t }",'import { live } from "../../probe";\nimport { t }')
        inject(browser,"  const startup = Promise.all(", "  live.activate=activate; cleanup(()=>{live.activate=async()=>{};});\n  const startup = Promise.all(")
        inject("src/repository/Workspace.tsx","  live.sessions++;","  live.sessions++; live.mounted++; live.root=w.repo.root;")
        inject("App.tsx","await wait(600);","""if (round+1<COUNT) {
        const path=round%2?"FIRST":"SECOND";
        const mounted=live.mounted;
        await live.activate(live.root);
        if(live.mounted!==mounted) throw Error("Reopened active workspace");
        await live.activate(path);
        for(let i=0;i<100 && (live.root!==path || live.commits!==200);i++) await wait(50);
        await wait(300);
        continue;
      } await wait(600);""".replace("COUNT",str(cycles)).replace("FIRST",str(repo)).replace("SECOND",str(other)))
    if args.commits:
        inject("probe.ts","sessions:0","select:async (_index:number)=>{},loaded:0,sessions:0")
        inject("src/repository/Workspace.tsx","  live.sessions++;","""  live.sessions++;
  live.select=async index=>{
    const commit=w.history()[index%200];
    w.select(commit);
    for(let n=0;n<100;n++){
      await new Promise<void>(resolve=>setTimeout(resolve,50));
      if(w.selected()?.sha===commit.sha && w.preview().patch && !w.busy().includes("Diff") && !w.busy().includes("Details")) {
        live.loaded++;
        return;
      }
    }
    throw Error("Diff unavailable");
  };
  cleanup(()=>{live.select=async()=>{};});""")
        inject("App.tsx",'      await writeFile("'+directory+'/open','      await live.select(round); await wait(200);\n      await writeFile("'+directory+'/open')
        inject("App.tsx","await wait(600);","if (round+1<"+str(cycles)+") continue; await wait(600);")
    if args.surface:
        inject("probe.ts","sessions:0","visit:async(_i:number)=>{},loaded:0,mounted:0,sessions:0")
        if args.editor_control:
            editor="src/repository/FileEditor.tsx"
            if args.editor_control=="hidden":
                source=(app/editor).read_text()
                start=source.index("<Editor\n")
                inject(editor,source[start:source.index("/>",start)+2],'<View class="flex-1"/>')
            else:
                inject(editor,"highlighting={prefs().syntax}","highlighting={false}")
        # 可解析的冲突已默认直达三栏，探针仅统计真实组件的挂载和释放。
        if args.surface=="diff" and not args.no_diff_view:
            # 在真实 DiffView 所在的 Each 生命周期计数，不能只凭补丁已经返回判断视图释放。
            viewer="src/repository/Viewer.tsx"
            inject(viewer,"import { DiffView,", 'import { live } from "../../probe";\nimport { DiffView,')
            source=(app/viewer).read_text()
            start=source.rindex("{() => (",0,source.index("<DiffView\n"))
            row=source[start:source.index("</Each>",start)].strip()
            assert row.endswith(")}") and row.count("<DiffView")==1
            inject(viewer,row,"{() => { live.mounted++; cleanup(()=>{live.mounted--;}); return ("+row[len("{() => ("):-2]+"); }}")
        if args.surface!="diff":
            view="FileEditor" if args.surface=="editor" else "MergeViewer"
            path="src/repository/"+view+".tsx"
            inject(path,"import {", 'import { live } from "../../probe";\nimport {')
            anchor="const start = w.editorPath();" if args.surface=="editor" else "const saved = w.mergeDrafts.get(path);"
            inject(path,anchor,"live.mounted++;cleanup(()=>{live.mounted--;});"+anchor)
            if args.surface=="editor":
                inject(path,"original.set(draft?.original ?? disk);","original.set(draft?.original ?? disk); live.loaded++;")
        inject("src/repository/Workspace.tsx","  live.sessions++;", """  live.sessions++;
  live.visit=async i=>{
    const kind:string="KIND", wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
    const file=w.files().find(f=>f.path==="sample"+(kind==="merge"?0:i%12)+".ts");
    if(!file)throw Error("fixture file unavailable");
    if(kind==="editor")w.openEditor(file.path);
    else w.showFile(file);
    for(let n=0;n<100;n++){
      if(kind==="editor"?live.loaded===i+1:kind==="merge"?live.mounted===1:!!w.preview().patch)break;
      await wait(50);
    }
    if(kind==="merge"&&live.mounted===1||kind==="diff"&&w.active()?.path===file.path&&w.preview().patch?.includes(file.path))live.loaded++;
    await wait(180);
  };
  cleanup(()=>{live.visit=async()=>{};});""".replace("KIND",args.surface))
        inject("probe.ts","sessions:0","hide:()=>{},sessions:0")
        inject("src/repository/Workspace.tsx","  live.sessions++;","  live.sessions++; live.hide=()=>{w.closeEditor();w.showFile(null);};cleanup(()=>{live.hide=()=>{};});")
        inject("App.tsx",'      await writeFile("'+directory+'/open','      await live.visit(round);\n      await writeFile("'+directory+'/open')
        inject("App.tsx","await wait(600);","live.hide();await wait(120);if(live.mounted)throw Error('Surface retained');if(round+1<"+str(cycles)+")continue;await wait(600);")
    if args.idle:
        inject("App.tsx","await wait(600);", "if (round+1<"+str(cycles)+") { await wait(4000); continue; } await wait(600);")
    if args.sidebar:
        inject("probe.ts","sessions:0","step:async()=>{},files:0,trees:0,mounts:0,visible:0,treeMs:0,sessions:0")
        tree="src/ui/files/FileTree.tsx"
        inject(tree,"import { Hint }",'import { live } from "../../../probe";\nimport { Hint }')
        inject(tree,"  function choose(", """
  live.trees++; live.mounts++;
  cleanup(()=>{live.trees--;});
  if(p.check) {
    const step=async()=>{
      const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
      const start=Date.now();
      rootOnly.set(false); collapse(); await wait(150);
      // 样本全部在 src 下。折叠后保留分组和顶层目录，不能出现文件或展开的子目录。
      const collapsed=visible();
      if(collapsed.filter(r=>r.root).length!==ROOTS ||
         !collapsed.some(r=>r.directory) ||
         collapsed.some(r=>!r.root && (!r.directory || r.depth!==1 || r.open || r.file)))
        throw Error("Collapse failed: "+JSON.stringify(collapsed.slice(0,3).map(r=>[r.title,r.depth,r.open])));
      closed.set(new Set()); await wait(150);
      search("sample0.ts"); await wait(250);
      if(visible().filter(r=>r.file).length!==1) throw Error("Search failed");
      search("");
      for(const next of ["List","Tree","Compact"] as const) {
        mode.set(next); await wait(150);
        if(visible().filter(r=>r.file).length!==COUNT) throw Error(next);
      }
      // 批量勾选使用根组的真实成员，清空时验证没有残留范围。
      const group=visible().find(row=>row.root && row.members?.length===COUNT);
      if(!group) throw Error("Missing root membership");
      toggle(group);
      await wait(80);
      if(p.checked?.size!==COUNT)throw Error("Include all failed");
      toggle(group);
      await wait(80);
      if(p.checked?.size)throw Error("Exclude all failed");
      live.visible=visible().length;
      live.treeMs=Date.now()-start;
    };
    live.step=step;
    cleanup(()=>{if(live.step===step) live.step=async()=>{};});
  }
  function choose(""".replace("COUNT",str(args.sidebar)).replace("ROOTS","2" if args.untracked else "1"))
        inject("probe.ts","sessions:0","tabs:async(_mark:(tab:string)=>Promise<void>)=>{},sessions:0")
        inject("src/repository/Workspace.tsx","  live.sessions++;","""
  live.sessions++;
  live.tabs=async mark=>{
    const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
    w.showTab("Branches"); await wait(200); await mark("branches");
    w.select(w.history()[0]);
    for(let i=0;i<100 && w.busy().includes("Details");i++) await wait(50);
    await wait(200);
    if(w.detail().files.length!==COUNT) throw Error("Commit size");
    await mark("commit");
    w.showTab("Changes"); await wait(250); await mark("changes");
    live.files=w.files().length;
  };
  cleanup(()=>{live.tabs=async()=>{};});""".replace("COUNT",str(args.sidebar)))
        mark="async()=>{}"
        if samples:
            mark="""async (tab:string)=>{
              if(!SAMPLES.includes(round)) return;
              await writeFile("ROOT/"+tab+round,JSON.stringify(live));
              for(let n=0;n<300;n++){
                try { await stat("ROOT/resume"+tab+round); return; }
                catch { await wait(50); }
              }
              throw Error("Panel sampling timed out");
            }""".replace("ROOT",directory).replace("SAMPLES",json.dumps(samples))
        inject("App.tsx",'      await writeFile("'+directory+'/open','      await live.tabs('+mark+'); await live.step();\n      await writeFile("'+directory+'/open')
        inject("App.tsx","await wait(600);","if (round+1<"+str(cycles)+") continue; await wait(600);")
    if args.filters:
        inject("probe.ts","sessions:0","filter:(_value:boolean)=>{},sessions:0")
        inject("src/repository/Workspace.tsx","  live.sessions++;","  live.sessions++; live.filter=v=>w.filtering.set(v); cleanup(()=>{live.filter=()=>{};});")
        inject("App.tsx","await wait(600);","if (round+1<"+str(cycles)+") { live.filter(true); await wait(250); live.filter(false); await wait(400); continue; } await wait(600);")
    if args.toggle_list:
        inject("probe.ts","export const live=", 'import { signal } from "nsh"; export const show=signal(true); export const live=')
        inject("App.tsx","import { live }","import { live, show }")
        inject("App.tsx","await wait(600);","if (round+1<"+str(cycles)+") { show.set(false); await wait(200); if(live.rows) throw Error('Rows retained'); show.set(true); await wait(400); continue; } await wait(600);")
        path="src/repository/Timeline.tsx"
        inject(path,"import { t }",'import { show } from "../../probe";\nimport { t }')
        inject(path,"<List\n",'<If when={show()}><List\n')
        inject(path,"</List>","</List></If>")
    if images:
        inject("probe.ts","sessions:0","loaded:0,sessions:0")
        # 在实际绘制的图层上统计原生加载完成次数，确保比较两侧都已经解码。
        inject("src/ui/diff/ImageSurface.tsx","import { Canvas,", 'import { live } from "../../../probe";\nimport { Canvas,')
        inject("src/ui/diff/ImageSurface.tsx","src={file.src!}", "onLoad={()=>live.loaded++} src={file.src!}")
        inject("src/repository/Workspace.tsx","  live.sessions++;", """
  live.sessions++;
  async function compare() {
    const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
    await wait(2100);
    for (let i=0;i<IMAGE_COUNT;i++) {
      const file=w.files().find(f=>f.source==="work" && f.path==="sample"+i+".png");
      if (!file) throw Error("Image missing");
      w.showFile(file);
      for (let j=0;j<100 && live.loaded<(i+1)*2;j++) await wait(100);
      if (live.loaded<(i+1)*2) throw Error("Images did not load");
      await wait(300);
      await writeFile("ROOT/image"+i,JSON.stringify(live));
    }
    w.showFile(null);
    await wait(2000);
    await writeFile("ROOT/released",JSON.stringify({...live,preview:!!w.preview().media}));
    await wait(500);
    Window.get("main")?.close();
  }
  void compare();
""".replace("ROOT",directory).replace("IMAGE_COUNT",str(args.image_count)))
        inject("src/repository/Workspace.tsx","import { live }",'import { writeFile } from "fs/promises";\nimport { Window } from "nsh/desktop";\nimport { live }')
        inject("App.tsx","await wait(600);","while(visible()) await wait(100);")
    subprocess.run([NSH,"package","--target","macos","--sign","-","-o","dist"],
                   cwd=app,env=dict(env,PATH=os.environ["PATH"]),check=True)
    bundle=app/"dist/GitUIMemory.app"
    if args.runner:
        # 仅替换临时副本的宿主。探针仍使用临时权限、测试仓库和注入计数器的 bundle。
        shutil.copy2(args.runner,bundle/"Contents/MacOS/GitUIMemory")
        subprocess.run(["codesign","--force","--sign","-",str(bundle)],check=True)
    child=subprocess.Popen([str(bundle/"Contents/MacOS/GitUIMemory")],env=env)
    try:
        peak=0
        first_sample=None
        for i in range(cycles):
            phases=["open"]+(["image"+str(n) for n in range(args.image_count)]+["released"] if images else [])+["closed"]
            if same_window and i+1<cycles: phases=["open"]
            panels=["branches","commit","changes"] if args.sidebar and i in samples else []
            for phase in panels+phases:
                marker=root/(phase+str(i) if phase in ("open","closed") or phase in panels else phase)
                for tick in range(600 if args.sidebar or args.history_size>3000 else 150):
                    if marker.exists() and marker.stat().st_size: break
                    if child.poll() is not None: raise RuntimeError("Probe exited early")
                    if images:
                        peak=max(peak,int(subprocess.check_output(["ps","-o","rss=","-p",str(child.pid)])))
                    time.sleep(.1)
                else: raise TimeoutError(f"Missing {phase} marker in round {i}")
                state=json.loads(marker.read_text())
                rss=int(subprocess.check_output(["ps","-o","rss=","-p",str(child.pid)]))
                cpu=subprocess.check_output(["ps","-o","%cpu=","-p",str(child.pid)],text=True).strip()
                cpu_time=subprocess.check_output(["ps","-o","time=","-p",str(child.pid)],text=True)
                seconds=0.0
                for part in cpu_time.strip().split(":"):
                    seconds=seconds*60+float(part)
                now=time.monotonic()
                if first_sample is None:
                    first_sample=(now,seconds)
                elif phase=="open" and i==cycles-1:
                    elapsed=now-first_sample[0]
                    print(f"Elapsed {elapsed:.2f}s, mean process CPU {100*(seconds-first_sample[1])/elapsed:.3f}%")
                print(i,phase,rss,"KiB",cpu,"% CPU",state,flush=True)
                if phase in panels:
                    report=subprocess.check_output(["vmmap","-summary",str(child.pid)],text=True,timeout=10)
                    print(phase,next(line for line in report.splitlines() if line.startswith("Physical footprint:")),flush=True)
                    (root/f"resume{phase}{i}").touch()
                    continue
                if i in samples and (phase=="closed" or (same_window and phase=="open")):
                    heap=subprocess.run(["heap","-s","--noContent",str(child.pid)],capture_output=True,text=True,timeout=10)
                    for line in heap.stdout.splitlines():
                        if (line.startswith("All zones:") and line.endswith("bytes)")) or " non-object " in line: print(line.strip(),flush=True)
                    heap.check_returncode()
                    result=subprocess.run(["vmmap","-summary",str(child.pid)],capture_output=True,text=True,timeout=15)
                    result.check_returncode()
                    if (args.repositories or args.surface) and phase=="closed":
                        # 保持窗口关闭，等待运行时和原生分配器延迟回收，再用相同口径采样。
                        time.sleep(10)
                        later=subprocess.check_output(["vmmap","-summary",str(child.pid)],text=True,timeout=10)
                        print("After 10s",next(line for line in later.splitlines() if line.startswith("Physical footprint:")),flush=True)
                    (root/f"resume{phase}{i}").touch()
                    for line in result.stdout.splitlines():
                        if line.startswith(("Physical footprint","MALLOC","VM_ALLOCATE","IOSurface","TOTAL ")): print(line,flush=True)
                if phase.startswith("image"):
                    assert state["loaded"]==2*(int(phase[5:])+1)
                elif phase=="released":
                    assert not state["preview"]
                elif phase=="open":
                    assert state["retained"] == 0, "Previous workspace data retained"
                    if args.sidebar: assert state["files"]==args.sidebar and state["visible"]>args.sidebar and state["trees"]==state["mounts"]==1
                    if args.untracked: assert state["gitStarted"] < 100+30*i, "Per-file Git process regression"
                    if args.surface and not (args.surface=="diff" and args.no_diff_view): assert state["mounted"]==1
                    if args.commits or args.surface: assert state["loaded"]==i+1
                    if args.repositories:
                        assert state["root"]==str(other if i%2 else repo)
                        if "rows" in state:
                            if i==0: initial_rows=state["rows"]
                            assert initial_rows>0 and state["rows"]<=initial_rows*2, "Previous repository rows retained"
                            assert state["created"]<initial_rows*2, "History list rebuilt on switch"
                    if args.filters:
                        # 允许初次布局调整可见行，但打开筛选不应每次重建整张列表。
                        if i==0: initial_rows=state["created"]
                        assert initial_rows>0 and state["created"]<initial_rows*2, "History list rebuilt"
                    assert state["sessions"]==(0 if args.welcome else 1) and state["commits"]==(0 if args.welcome or args.no_history else 200)
                else:
                    assert state["gitActive"] == 0, "Git processes still active after close"
                    assert state["retained"] == 0, "Editor or preview data still retained after close"
                    assert not state.get("mounted") or args.repositories, "View still mounted after close"
                    assert not state.get("trees")
                    assert not state.get("rows") and not state["open"] and not state["sessions"] and not state["commits"]
                    if images: print("sampled peak",max(peak,rss),"KiB")
                    elif i+1<cycles: subprocess.run(["open",str(bundle)],check=True)
        child.wait(timeout=5)
    finally:
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=5)
