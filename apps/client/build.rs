fn main() {
    println!("cargo:rerun-if-changed=nsh.json");
    let config: serde_json::Value =
        serde_json::from_str(include_str!("nsh.json")).expect("parse nsh.json");
    let name = config["name"]
        .as_str()
        .expect("nsh.json must define a name");
    println!("cargo:rustc-env=GITUI_PRODUCT_NAME={name}");
}
