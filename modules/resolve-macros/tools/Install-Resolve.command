#!/bin/zsh
set -eu
release_dir="${0:A:h}"
runner_dir="$release_dir/Resolve/tools"
if [[ -f "$release_dir/install-update.mjs" ]]; then runner_dir="$release_dir"; fi
package="${1:-$release_dir/lightlab-resolve-1.2.11.hubble-module}"
app="/Applications/Hubble.app/Contents"
runtime="$app/MacOS/HubbleAgentNode"
kit="$app/Library/HubbleAgent/modules/developer-kit.tar.gz"
if [[ ! -x "$runtime" || ! -r "$kit" ]]; then
  print -u2 'Install Hubble on this Mac before running the Resolve update.'
  exit 1
fi
if [[ ! -f "$package" || ! -f "$runner_dir/install-update.mjs" ]]; then
  print -u2 'Unzip the complete Resolve release and run Install-Resolve.command from that folder.'
  exit 1
fi
kit_dir="$(/usr/bin/mktemp -d "${TMPDIR:-/tmp}/resolve-update.XXXXXXXX")"
trap '/bin/rm -f "$kit_dir/service-client.mjs"; /bin/rmdir "$kit_dir"' EXIT
/usr/bin/tar -xOzf "$kit" hubble-module-developer-kit/service-client.mjs > "$kit_dir/service-client.mjs"
"$runtime" "$runner_dir/install-update.mjs" "$kit_dir/service-client.mjs" "$package"
