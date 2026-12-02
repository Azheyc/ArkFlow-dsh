#!/bin/bash
set -eu
export PATH=/usr/bin:/bin:/usr/sbin:/sbin

fail() { printf '\n%s\n' "$1" >&2; exit 1; }
prompt() {
  local reply
  printf '%s [y/N] ' "$1"
  read -r reply && [[ "$reply" == [yY] ]]
}
info() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"; }
signature_hash() { codesign -dvvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }

source_app="$(cd -P "$(dirname "$0")" && pwd)/NovaFlow.app"
name=NovaFlow.app
system_app="/Applications/$name"
user_app="$HOME/Applications/$name"
printf '%s\n' 'NovaFlow · macOS 安装与修复' '请先退出 NovaFlow。此工具只处理与当前安装包对应的 NovaFlow。'
[[ ! -L "$source_app" && -d "$source_app" ]] && [[ "$(info "$source_app" CFBundleIdentifier)" == vip.ycnovaflow.desktop ]] &&
  codesign --verify --deep --strict "$source_app" || fail '请从完整的 NovaFlow 安装镜像中运行此工具。'
source_hash=$(signature_hash "$source_app")
[[ -n "$source_hash" ]] || fail '无法读取安装包的代码签名。'

target=${1:-$system_app}
if [[ $# == 0 && ! -e "$system_app" && -d "$user_app" ]]; then target=$user_app; fi
[[ $# -le 1 && ( "$target" == "$system_app" || "$target" == "$user_app" ) && ! -L "$target" ]] || fail '请选择「应用程序」中的 NovaFlow.app。'
if [[ ! -e "$target" ]]; then
  if [[ $# == 0 && ! -w /Applications ]]; then target=$user_app; fi
  prompt "尚未找到 NovaFlow。现在安装到 ${target}？" || exit 0
  parent=$(dirname "$target")
  mkdir -p "$parent"
  staging=$(mktemp -d "$parent/.novaflow-install.XXXXXX") || fail '请用 Finder 将 NovaFlow 拖入「应用程序」，再运行此工具。'
  trap 'rm -rf "$staging"' EXIT
  ditto "$source_app" "$staging/$name" && codesign --verify --deep --strict "$staging/$name" || fail '复制未完成，请重新安装。'
  mv -n "$staging/$name" "$parent/" && [[ ! -e "$staging/$name" ]] || fail '安装目录已有 NovaFlow，请用 Finder 确认版本。'
fi
[[ -d "$target" && "$(info "$target" CFBundleIdentifier)" == vip.ycnovaflow.desktop &&
   "$(info "$target" CFBundleVersion)" == "$(info "$source_app" CFBundleVersion)" ]] || fail '安装的应用与当前安装包版本不符。请从当前安装包重新拖入 NovaFlow。'
printf '正在检查 %s …\n' "$target"
if ! codesign --verify --deep --strict "$target" 2>/dev/null; then
  # The embedded executable and all nested code must still match the verified source.
  seal=Contents/_CodeSignature/CodeResources
  [[ ! -L "$target/$seal" ]] || fail '签名文件异常，请从安装包重新拖入 NovaFlow。'
  changes=$(rsync -rlcni --delete --exclude="/$seal" "$source_app/" "$target/") || fail '无法核对应用文件，请重新安装。'
  [[ -z "$changes" && "$(signature_hash "$target")" == "$source_hash" ]] || fail '应用内容与安装包不一致，请从安装包重新拖入 NovaFlow 并选择替换。'
  printf '%s\n' '正在恢复本机临时签名…'
  codesign --force --sign - --preserve-metadata=identifier,requirements,entitlements,flags,runtime "$target" || fail '签名修复失败，请重新安装。'
elif [[ "$(signature_hash "$target")" != "$source_hash" ]]; then
  fail '应用签名与安装包不一致，请使用对应版本的安装包。'
fi
codesign --verify --deep --strict "$target" || fail '签名验证失败，请重新安装。'
xattr -rsd com.apple.quarantine "$target" || fail '无法移除隔离标记。请将应用安装到当前用户可写的「应用程序」目录后重试。'
printf '%s\n' '修复完成。'
if prompt '现在打开 NovaFlow？'; then open "$target"; fi
