#!/usr/bin/env bash
# Makes your own signing key for the tab app, once, so that new versions install over old ones.
# Needs: java (for keytool), openssl and the GitHub command line, signed in. The key stays on this laptop and in your repo's secrets.
set -euo pipefail
repo=Boombaybay12334/peira-lab
dir="$HOME/.config/peira-lab"; key="$dir/tab-signing.p12"; mkdir -p "$dir"; chmod 700 "$dir"
[ ! -e "$key" ] || { echo "You already have a key at $key. Nothing was changed."; exit 1; }
umask 077
openssl rand -base64 30 | tr -d '\n' > "$dir/tab-signing.password"
keytool -genkeypair -keystore "$key" -storetype PKCS12 -alias peira -keyalg EC -groupname secp256r1 -validity 10950 -dname "CN=Peira Lab" -storepass:file "$dir/tab-signing.password"
base64 -w0 "$key" | gh secret set PEIRA_KEYSTORE_BASE64 -R "$repo"
gh secret set PEIRA_KEY_PASSWORD -R "$repo" < "$dir/tab-signing.password"
echo "Done. Keep a copy of $dir somewhere safe: without it, updates would mean reinstalling."
