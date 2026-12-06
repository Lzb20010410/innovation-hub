# 附件上传与预览 · 设计文档

- **日期**：2026-07-19
- **状态**：已实现并验证
- **涉及范围**：投稿页附件上传、详情页附件预览与删除

## 背景

此前投稿只支持纯文本（markdown 正文），无法上传辅助文件。目标：

1. 投稿时支持附加**多个文件**（图片 / PDF / Office / 压缩包等）
2. 详情页按类型**预览**（图片灯箱 / PDF 浏览器查看 / 其余下载）
3. 作者或管理员可**删除**附件

## 架构：先传后关联

- 文件存**服务器文件系统** `server/data/uploads/`，文件名用 `UUID + 原扩展`（防重名、不可枚举），数据库只存元数据（`attachments` 表）
- 投稿页**选文件即上传**至 `POST /api/uploads`（需登录，multer 处理），返回元数据
- 提交 / 存草稿时，附件元数据数组随现有 JSON 体传入 `POST /innovations`，后端写入 `attachments` 行完成关联
- 提交前移除附件时，`DELETE /api/uploads/:stored_name` 清理磁盘孤儿文件
- **文件绝不存数据库**（大附件会撑大 SQLite 单文件库，备份与 WAL 归档成本随之上升），只存文件系统

## 后端接口

| 接口 | 方法 | 权限 | 说明 |
|---|---|---|---|
| `/api/uploads` | POST | 需登录 | multer 单文件上传，10MB，类型白名单 |
| `/api/uploads/:stored_name` | DELETE | 需登录 | 清理未关联的孤儿文件 |
| `/innovations/:id/attachments/:attId` | DELETE | 作者/admin | 删除附件（DB 记录 + 磁盘文件） |
| `/uploads/*` | GET（静态） | 公开 | 附件访问（UUID 文件名不可枚举） |

`GET /innovations/:id` 返回自动包含 `attachments` 数组。

## 限制与安全

- 每篇最多 5 个附件，单文件 ≤ 10MB
- 类型白名单：图片(jpg/jpeg/png/gif/webp)、pdf、doc/docx/xls/xlsx/ppt/pptx、txt、zip
- 存盘文件名使用 UUID + 白名单扩展名，防路径穿越
- multer 1.x：修正非 ASCII 文件名 latin1→utf8 编码（保证中文文件名正常）

## 前端组件

- **投稿页**：antd Upload（picture 列表，选文件即上传，最多 5 个，大小与类型前端预拦截，可移除）
- **Attachments 组件**（`client/src/components/Attachments.tsx`，可复用）：按类型渲染
  - 图片：antd Image.PreviewGroup 灯箱
  - PDF：新标签页浏览器查看，加下载链接
  - 其余：图标 + 文件名 + 大小 + 下载
  - canDelete 切删除按钮
- **详情页**：在正文后、操作栏前展示附件区块，作者/管理员可见删除按钮

## 验证

- 后端 `tsc --noEmit`、前端 `build` 通过
- 端到端：上传 PNG/PDF 成功 → EXE 拦截 → 未登录 401 → 投稿关联 → 详情返回附件 → 文件可访问 → 非作者 403 → 作者删除成功 → DB 附件数正确减少

## 后续可选

- 投稿后再增补附件（编辑页）
- 附件备份脚本同步 `uploads/` 目录
- 附件访问权限细颗粒度（非公开草案的附件仅作者可见）
