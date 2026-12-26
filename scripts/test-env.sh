# 原生测试固定使用系统搜索路径，避免用户工具链影响可复现性。
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CARGO_HOME RUSTUP_HOME RUSTC CARGO RUSTFLAGS
