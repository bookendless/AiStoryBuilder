#!/usr/bin/env bash
# 未署名の APK に署名し、検証まで行う（CI 用）。
#   sign-android-apk.sh <入力APK> <出力APK>
# 環境変数:
#   ANDROID_KEYSTORE_BASE64  キーストアを base64 にしたもの（必須）
#   ANDROID_STORE_PASSWORD   キーストアのパスワード（必須）
#   ANDROID_KEY_ALIAS        鍵が複数あるときだけ指定
#   ANDROID_KEY_PASSWORD     鍵のパスワードがキーストアと違うときだけ指定
set -euo pipefail

input=$1
output=$2
: "${ANDROID_KEYSTORE_BASE64:?が未登録です}"
: "${ANDROID_STORE_PASSWORD:?が未登録です}"

tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode --ignore-garbage > "$work/release.keystore"

args=(--ks "$work/release.keystore" --ks-pass env:ANDROID_STORE_PASSWORD)
if [ -n "${ANDROID_KEY_ALIAS:-}" ]; then args+=(--ks-key-alias "$ANDROID_KEY_ALIAS"); fi
if [ -n "${ANDROID_KEY_PASSWORD:-}" ]; then args+=(--key-pass env:ANDROID_KEY_PASSWORD); fi

"${tools}zipalign" -f -P 16 4 "$input" "$work/aligned.apk"
"${tools}apksigner" sign "${args[@]}" --out "$output" "$work/aligned.apk"
"${tools}apksigner" verify --print-certs "$output"
