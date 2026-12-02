//! 树：可展开、可选中、键盘可达的层级列表。用于设置侧栏与文件树。
//!
//! 行为来自 `nsh_base::tree`（展开/折叠、方向键、Home/End、typeahead、选中语义、
//! 无障碍 role 全由它提供）。本层只做映射：把「带缩进的扁平节点表」转成
//! `TreeItem` 树，并把行高、字号、选中色统一。
//!
//! 用法：
//! ```ignore
//! ui::tree::tree(
//!     vec![
//!         ui::tree::node("general", "General", vec![]),
//!         ui::tree::node("git", "Git", vec![ui::tree::node("git.tools", "Tools", vec![])]),
//!     ],
//!     Some(selected_id),
//!     move |id| select(id),
//! )
//! ```

use crate::design;
use crate::ui;
use nsh_core::element::IntoProp;
use nsh_core::prelude::*;
use std::collections::BTreeMap;

pub(crate) use nsh_base::{SelectValue, TreeEntry, TreeItem};

/// 一个节点。`children` 为空时是不可展开的叶子。
pub(crate) fn node(
    id: impl Into<SharedString>,
    label: impl Into<SharedString>,
    children: Vec<TreeItem>,
) -> TreeItem {
    // `TreeItem` 是 non_exhaustive：只能 default 后逐字段赋值。
    let mut item = TreeItem::default();
    item.id = id.into();
    item.label = label.into();
    item.children = children;
    return item;
}

#[derive(Default)]
struct FileDirectory {
    directories: BTreeMap<String, FileDirectory>,
    files: Vec<String>,
}

pub(crate) fn file_tree(
    paths: impl IntoIterator<Item = String>,
    merge_empty_dirs: bool,
    compact_single_child: bool,
) -> (Vec<TreeItem>, Vec<SharedString>) {
    let mut root = FileDirectory::default();
    for path in paths {
        let mut segments = path.split('/').collect::<Vec<_>>();
        if segments.is_empty() {
            continue;
        }
        segments.pop();
        let mut directory = &mut root;
        for segment in segments {
            directory = directory
                .directories
                .entry(segment.to_string())
                .or_default();
        }
        directory.files.push(path);
    }
    let items = directory_items(&root, "", merge_empty_dirs, compact_single_child);
    let expanded = folder_ids(&items);
    return (items, expanded);
}

fn directory_items(
    directory: &FileDirectory,
    parent: &str,
    merge_empty_dirs: bool,
    compact_single_child: bool,
) -> Vec<TreeItem> {
    let mut items = Vec::new();
    for (name, child) in &directory.directories {
        let mut path = if parent.is_empty() {
            name.clone()
        } else {
            format!("{parent}/{name}")
        };
        // 展示名是相对最近可见父目录的路径段；只有根层目录显示从仓库根起的完整路径，
        // 子目录不再重复父目录前缀。节点 id 仍用完整路径，选中、展开与右键动作不变。
        let mut label = name.clone();
        let mut child = child;
        while compact_single_child && child.files.is_empty() && child.directories.len() == 1 {
            let (name, next) = child.directories.iter().next().unwrap();
            path = format!("{path}/{name}");
            label = format!("{label}/{name}");
            child = next;
        }
        let mut children = directory_items(child, &path, merge_empty_dirs, compact_single_child);
        if !merge_empty_dirs || !child.files.is_empty() {
            items.push(node(format!("directory:{path}"), label, children));
        } else {
            // 目录自身被折叠进父层级：子项提升一级，展示名补回被折叠的路径段。
            for item in &mut children {
                item.label = format!("{label}/{}", item.label.as_ref()).into();
            }
            items.extend(children);
        }
    }
    for path in &directory.files {
        let name = path.rsplit('/').next().unwrap_or(path.as_str());
        items.push(node(format!("file:{path}"), name.to_string(), Vec::new()));
    }
    return items;
}

pub(crate) fn folder_ids(items: &[TreeItem]) -> Vec<SharedString> {
    let mut ids = Vec::new();
    for item in items {
        if !item.children.is_empty() {
            ids.push(item.id.clone());
            ids.extend(folder_ids(&item.children));
        }
    }
    return ids;
}

/// 一棵树。`selected` 是当前选中节点的 id；`on_select` 收到被选中的 id，
/// 由调用方对照自己的 id 表决定做什么（ui 层不认识业务 id）。
pub(crate) fn tree(
    items: Vec<TreeItem>,
    selected: Option<SharedString>,
    on_select: impl Fn(&str) + 'static,
) -> impl IntoElement {
    return tree_inner(
        items,
        Vec::new(),
        || None,
        SelectValue::from(selected),
        on_select,
        |_| {},
        None,
    );
}

/// 带应用内行内容的树。树的层级、选中、焦点与键盘样式仍由此公共组件统一处理。
pub(crate) fn tree_with_renderer<M>(
    items: Vec<TreeItem>,
    default_expanded: Vec<SharedString>,
    expanded: impl Fn() -> Option<Vec<SharedString>> + 'static,
    selected: impl IntoProp<SelectValue, M> + 'static,
    on_select: impl Fn(&str) + 'static,
    on_expanded: impl Fn(Vec<SharedString>) + 'static,
    render_item: impl Fn(&TreeEntry) -> AnyElement + 'static,
) -> impl IntoElement {
    return tree_inner(
        items,
        default_expanded,
        expanded,
        selected,
        on_select,
        on_expanded,
        Some(std::rc::Rc::new(render_item)),
    );
}

fn tree_inner<M>(
    items: Vec<TreeItem>,
    default_expanded: Vec<SharedString>,
    expanded: impl Fn() -> Option<Vec<SharedString>> + 'static,
    selected: impl IntoProp<SelectValue, M> + 'static,
    on_select: impl Fn(&str) + 'static,
    on_expanded: impl Fn(Vec<SharedString>) + 'static,
    render_item: Option<std::rc::Rc<dyn Fn(&TreeEntry) -> AnyElement>>,
) -> impl IntoElement {
    let on_select = std::rc::Rc::new(on_select);
    let on_expanded = std::rc::Rc::new(on_expanded);
    let mut tree = nsh_base::tree()
        .items(items)
        .expanded(expanded)
        .default_expanded(default_expanded)
        .w_full()
        .h_full()
        .selected(selected)
        .item_class(
            "group hover:bg-secondary selected:bg-accent focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
        )
        .item_style(move |style| {
            style
                .h(px(ui::ROW))
                .px(px(ui::GAP_XS))
                .text_size(px(ui::BODY))
                .text_color(move || design::text())
        });
    if let Some(render_item) = render_item {
        tree = tree.render_item(move |entry: &TreeEntry| render_item(entry));
    }
    return tree
        .on_selected_change(move |id: &SharedString| on_select(id.as_ref()))
        .on_expanded_change(move |ids: &Vec<SharedString>| on_expanded(ids.clone()));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn node_ids_are_kept_verbatim() {
        // id 是选中与展开的键，必须原样保存：调用方靠它识别节点。
        let leaf = node("git.tools", "Tools", vec![]);
        assert_eq!(leaf.id.as_ref(), "git.tools");
        assert_eq!(leaf.label.as_ref(), "Tools");
        assert!(leaf.children.is_empty());
    }

    #[test]
    fn a_node_with_children_is_a_folder() {
        let folder = node("git", "Git", vec![node("git.tools", "Tools", vec![])]);
        assert_eq!(folder.children.len(), 1);
    }

    #[test]
    fn file_tree_obeys_directory_preferences() {
        let paths = vec!["src/git/deep/file.rs".to_string()];
        let (plain, _) = file_tree(paths.clone(), false, false);
        assert_eq!(plain[0].label.as_ref(), "src");

        let (compact, expanded) = file_tree(paths.clone(), false, true);
        assert_eq!(compact[0].label.as_ref(), "src/git/deep");
        assert_eq!(expanded[0].as_ref(), "directory:src/git/deep");

        let (merged, _) = file_tree(paths, true, false);
        assert_eq!(merged[0].id.as_ref(), "directory:src/git/deep");
        assert_eq!(
            merged[0].children[0].id.as_ref(),
            "file:src/git/deep/file.rs"
        );
    }

    #[test]
    fn file_tree_defaults_all_nested_directories_to_expanded() {
        let paths = vec![
            "apps/client/README.md".to_string(),
            "apps/client/src/app/session.rs".to_string(),
            "apps/client/src/features/changes.rs".to_string(),
            "apps/client/src/ui/tree.rs".to_string(),
        ];
        let (items, expanded) = file_tree(paths, true, true);
        let expanded = expanded
            .iter()
            .map(SharedString::as_ref)
            .collect::<Vec<_>>();

        assert_eq!(
            expanded,
            vec![
                "directory:apps/client",
                "directory:apps/client/src/app",
                "directory:apps/client/src/features",
                "directory:apps/client/src/ui",
            ]
        );
        let client = items
            .iter()
            .find(|item| item.id.as_ref() == "directory:apps/client")
            .expect("merged apps/client directory");
        assert!(
            client
                .children
                .iter()
                .any(|item| item.id.as_ref() == "file:apps/client/README.md")
        );
    }

    #[test]
    fn nested_directory_labels_drop_the_parent_prefix() {
        // 根层目录显示从仓库根起的路径，子目录只显示相对父目录的路径段。
        let paths = vec!["src/git/file.rs".to_string(), "src/lib.rs".to_string()];
        let (items, _) = file_tree(paths, false, false);
        let git = items[0]
            .children
            .iter()
            .find(|item| item.id.as_ref() == "directory:src/git")
            .expect("nested directory should be present");

        assert_eq!(items[0].label.as_ref(), "src");
        assert_eq!(git.label.as_ref(), "git");
        assert_eq!(git.id.as_ref(), "directory:src/git");
    }

    #[test]
    fn compacted_child_directory_keeps_only_its_own_path_segments() {
        // 回归：子层级曾显示 apps/client/src/features/changes，应显示 src/features/changes。
        let paths = vec![
            "apps/client/nsh.json".to_string(),
            "apps/client/src/features/changes/view.rs".to_string(),
        ];
        let (items, _) = file_tree(paths, true, true);
        let client = items
            .iter()
            .find(|item| item.id.as_ref() == "directory:apps/client")
            .expect("root level directory should merge to apps/client");
        let changes = client
            .children
            .iter()
            .find(|item| item.id.as_ref() == "directory:apps/client/src/features/changes")
            .expect("compacted child directory should be present");

        assert_eq!(client.label.as_ref(), "apps/client");
        assert_eq!(changes.label.as_ref(), "src/features/changes");
    }

    #[test]
    fn merged_away_directory_prefix_stays_in_child_labels() {
        // 只含子目录的层级被合并掉时不单独占行，子目录的展示名仍要带上前缀。
        let paths = vec!["src/git/deep/file.rs".to_string()];
        let (items, _) = file_tree(paths, true, false);

        assert_eq!(items[0].id.as_ref(), "directory:src/git/deep");
        assert_eq!(items[0].label.as_ref(), "src/git/deep");
    }
}
