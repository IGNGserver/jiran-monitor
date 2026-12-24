import { expect, test } from '@playwright/test';
import { ASSET_PATTERNS, COUNTS, TOOLS } from '../src/data/product';
import { findStableRelease, pickStable } from '../src/data/release';
import { CONTENT } from '../src/i18n/content';

// 站点上的数字必须与支持矩阵自洽（产品 README「Supported tools」表）
test('支持矩阵计数与 README 一致', () => {
  expect(TOOLS).toHaveLength(COUNTS.rows);
  expect(TOOLS.filter((t) => t.u)).toHaveLength(COUNTS.usage);
  expect(TOOLS.filter((t) => t.l)).toHaveLength(COUNTS.limits);
  expect(TOOLS.filter((t) => t.s)).toHaveLength(COUNTS.sessions);
  expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
});

test('首屏统计数字来自同一份计数', () => {
  for (const lang of ['zh', 'en'] as const) {
    const n = CONTENT[lang].hero.stats.map((s) => s.n);
    expect(n).toEqual([String(COUNTS.rows), String(COUNTS.usage), String(COUNTS.limits), '0']);
  }
});

test('正式版不在第一页时仍能找到', async () => {
  const release = (tag: string, prerelease: boolean, assets: { name: string; size: number }[] = []) => ({
    tag_name: tag,
    published_at: '2026-01-01T00:00:00Z',
    draft: false,
    prerelease,
    assets,
  });
  const pages: Record<string, unknown[]> = {
    '1': Array.from({ length: 30 }, (_, i) => release(`v9.9.${i}`, true)),
    '2': [{ ...release('v1.3.0', false), body: '<!-- jiran-release:partial -->' }, release('v1.2.1', false)],
  };
  const calls: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const page = new URL(url).searchParams.get('page') ?? '1';
    return { ok: true, json: async () => pages[page] ?? [] } as Response;
  }) as typeof fetch;

  const info = await findStableRelease('owner/repo', {}, fakeFetch);
  expect(info?.tag).toBe('v1.2.1');
  expect(calls).toHaveLength(2);
});

test('发布链接只由仓库常量和安全段构造', () => {
  const info = pickStable([
    {
      tag_name: 'v1.2.1',
      published_at: '2026-01-01T00:00:00Z',
      draft: false,
      prerelease: false,
      assets: [{ name: 'Jiran-1.2.1.deb', size: 1 }],
    },
  ]);
  expect(info?.url).toBe('https://github.com/IGNGserver/jiran-monitor/releases/tag/v1.2.1');
  expect(info?.assets.deb?.url).toBe(
    'https://github.com/IGNGserver/jiran-monitor/releases/download/v1.2.1/Jiran-1.2.1.deb',
  );
  expect(
    pickStable([
      {
        tag_name: 'bad/tag',
        published_at: '2026-01-01T00:00:00Z',
        draft: false,
        prerelease: false,
        assets: [],
      },
    ]),
  ).toBeNull();
});

test('移动端下载直链识别正式文件名和旧版文件名', () => {
  for (const [android, ios] of [
    ['jiran-android-v1.18.0.apk', 'jiran-ios-v1.18.0.ipa'],
    ['Jiran-Android-1.18.0.apk', 'Jiran-iOS-1.18.0.ipa'],
  ] as const) {
    const info = pickStable([{
      tag_name: 'v1.18.0', published_at: '2026-01-01T00:00:00Z', draft: false, prerelease: false,
      assets: ['jiran-ios-v1.18.0-unsigned.ipa', android, ios].map((name) => ({ name, size: 1 })),
    }]);
    expect(info?.assets.android?.url).toBe(`https://github.com/IGNGserver/jiran-monitor/releases/download/v1.18.0/${android}`);
    expect(info?.assets.ios?.url).toBe(`https://github.com/IGNGserver/jiran-monitor/releases/download/v1.18.0/${ios}`);
  }
});

test('Windows 资产模式匹配架构后缀与历史裸名，且不会跨架构误配', () => {
  for (const name of ['Jiran-Setup-1.14.0-x64.exe', 'Jiran-Setup-1.13.0.exe', 'Jiran-Setup-0.47.0-rev.36.exe']) {
    expect(ASSET_PATTERNS.winSetup.test(name), name).toBe(true);
  }
  for (const name of ['Jiran-Setup-1.14.0-arm64.exe', 'Jiran-Setup-arm64.exe']) {
    expect(ASSET_PATTERNS.winSetup.test(name), name).toBe(false);
  }
  for (const name of ['Jiran-1.14.0-x64.exe', 'Jiran-1.13.0.exe', 'Jiran-0.47.0-rev.36.exe']) {
    expect(ASSET_PATTERNS.winPortable.test(name), name).toBe(true);
  }
  for (const name of ['Jiran-1.14.0-arm64.exe', 'Jiran-Setup-1.14.0-x64.exe', 'Jiran-Setup-1.14.0-arm64.exe']) {
    expect(ASSET_PATTERNS.winPortable.test(name), name).toBe(false);
  }
  for (const name of ['Jiran-Setup-1.14.0-arm64.exe', 'Jiran-Setup-0.47.0-rev.36-arm64.exe']) {
    expect(ASSET_PATTERNS.winArm64Setup.test(name), name).toBe(true);
  }
  for (const name of ['Jiran-Setup-1.14.0-x64.exe', 'Jiran-Setup-1.13.0.exe', 'Jiran-1.14.0-arm64.exe']) {
    expect(ASSET_PATTERNS.winArm64Setup.test(name), name).toBe(false);
  }
  for (const name of ['Jiran-1.14.0-arm64.exe', 'Jiran-0.47.0-rev.36-arm64.exe']) {
    expect(ASSET_PATTERNS.winArm64Portable.test(name), name).toBe(true);
  }
  for (const name of ['Jiran-1.14.0-x64.exe', 'Jiran-1.13.0.exe', 'Jiran-Setup-1.14.0-arm64.exe']) {
    expect(ASSET_PATTERNS.winArm64Portable.test(name), name).toBe(false);
  }
});

test('同时存在 x64 与 ARM64 资产时，pickStable 按架构分别选中安装版与便携版', () => {
  const info = pickStable([
    {
      tag_name: 'v1.14.0',
      published_at: '2026-01-01T00:00:00Z',
      draft: false,
      prerelease: false,
      assets: [
        { name: 'Jiran-Setup-1.14.0-arm64.exe', size: 80 },
        { name: 'Jiran-Setup-1.14.0-x64.exe', size: 90 },
        { name: 'Jiran-1.14.0-arm64.exe', size: 70 },
        { name: 'Jiran-1.14.0-x64.exe', size: 75 },
        { name: 'Jiran-1.14.0.AppImage', size: 100 },
      ],
    },
  ]);
  const base = 'https://github.com/IGNGserver/jiran-monitor/releases/download/v1.14.0/';
  expect(info?.assets.winSetup).toEqual({ name: 'Jiran-Setup-1.14.0-x64.exe', url: base + 'Jiran-Setup-1.14.0-x64.exe', size: 90 });
  expect(info?.assets.winPortable).toEqual({ name: 'Jiran-1.14.0-x64.exe', url: base + 'Jiran-1.14.0-x64.exe', size: 75 });
  expect(info?.assets.winArm64Setup).toEqual({ name: 'Jiran-Setup-1.14.0-arm64.exe', url: base + 'Jiran-Setup-1.14.0-arm64.exe', size: 80 });
  expect(info?.assets.winArm64Portable).toEqual({ name: 'Jiran-1.14.0-arm64.exe', url: base + 'Jiran-1.14.0-arm64.exe', size: 70 });
});

test('旧版裸名 x64 资产仍映射到 x64 条目，且不会产生 ARM64 条目', () => {
  const info = pickStable([
    {
      tag_name: 'v1.13.0',
      published_at: '2026-01-01T00:00:00Z',
      draft: false,
      prerelease: false,
      assets: [
        { name: 'Jiran-Setup-1.13.0.exe', size: 1 },
        { name: 'Jiran-1.13.0.exe', size: 2 },
      ],
    },
  ]);
  expect(info?.assets.winSetup?.name).toBe('Jiran-Setup-1.13.0.exe');
  expect(info?.assets.winPortable?.name).toBe('Jiran-1.13.0.exe');
  expect(info?.assets.winArm64Setup).toBeUndefined();
  expect(info?.assets.winArm64Portable).toBeUndefined();
});

test('中英文下载区都提供 x64 与 ARM64 的 Windows 条目', () => {
  for (const lang of ['zh', 'en'] as const) {
    expect(CONTENT[lang].install.platforms.win.items.map((item) => item.asset)).toEqual([
      'winSetup',
      'winPortable',
      'winArm64Setup',
      'winArm64Portable',
    ]);
    for (const platform of Object.values(CONTENT[lang].install.platforms)) {
      for (const item of platform.items) {
        expect(Object.prototype.hasOwnProperty.call(ASSET_PATTERNS, item.asset), item.asset).toBe(true);
      }
    }
  }
});

test('中英文案结构一致', () => {
  const shape = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;
  expect(shape(CONTENT.en)).toEqual(shape(CONTENT.zh));
});
