#!/usr/bin/env node

/**
 * `tauri android init` が作るプロジェクトは Tauri の既定アイコンになるため、
 * src-tauri/icons/android のアイコンで置き換える。
 * アイコンを作り直すとき: npx tauri icon src-tauri/app-icon.json
 */

import fs from 'fs';

const source = 'src-tauri/icons/android';
const target = 'src-tauri/gen/android/app/src/main/res';

if (!fs.existsSync(target)) {
    console.error(`❌ ${target} がありません。先に tauri android init を実行してください`);
    process.exit(1);
}

fs.cpSync(source, target, { recursive: true });
console.log(`✅ Android のアイコンを ${target} へコピーしました`);
