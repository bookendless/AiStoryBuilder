import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Tauri プラグインは JS 側と Rust 側が対になって動く。片方だけ進むと、ビルドは通るのに
// 実行時の通信が壊れる（v2.4.0 の "missing client-config header" がこれ）。
const majorMinor = (version: string) => version.split('.').slice(0, 2).join('.');

const npmLock = JSON.parse(readFileSync(resolve('package-lock.json'), 'utf8')) as {
  packages: Record<string, { version?: string }>;
};
const cargoLock = readFileSync(resolve('src-tauri/Cargo.lock'), 'utf8');

const pairs = Object.entries(npmLock.packages).flatMap(([path, { version }]) => {
  const name = path.match(/^node_modules\/@tauri-apps\/(plugin-[a-z-]+|api)$/)?.[1];
  return name && version ? [{ crate: name === 'api' ? 'tauri' : `tauri-${name}`, version }] : [];
});

describe('Tauri の JS 側と Rust 側の版', () => {
  it('照合する対象が見つかる', () => {
    expect(pairs.map(({ crate }) => crate)).toContain('tauri-plugin-http');
  });

  it.each(pairs)('$crate のメジャー・マイナーが一致する', ({ crate, version }) => {
    const rust = cargoLock.match(new RegExp(`name = "${crate}"\\r?\\nversion = "([^"]+)"`))?.[1];
    expect(rust, `${crate} が Cargo.lock に無い`).toBeDefined();
    expect(majorMinor(rust!)).toBe(majorMinor(version));
  });
});
