## 变更目的

<!-- 为什么需要这项变更？关联的 issue / 讨论 / 版本号。 -->

## 变更范围

<!-- 影响哪些平台（桌面端 / Hub / 网页 / Android）、模块、接口或发布流程？ -->

## 验证

<!-- 列出实际执行过的命令与结果，不要填写未执行的命令；重活以 PR 上 CI 的 verify 为准。 -->

```text
npm run verify
```

## 已知风险与未完成项

<!-- 未覆盖的场景、回滚方式、后续任务。 -->

## 发布与部署

- [ ] 本 PR 不包含版本号、tag 或发布变更
- [ ] 若包含发布变更：`VERSION`、`package.json`、`package-lock.json` 已同步，且新增了 `.github/release-notes/<version>.md`
- [ ] 若涉及 NAS / 生产中枢部署，已说明目标设备与回滚点
