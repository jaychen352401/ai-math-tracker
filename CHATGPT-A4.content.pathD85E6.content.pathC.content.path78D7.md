# 部署与植入 ChatGPT 完整指南

本项目已将 `AI数学突破-检索版.html` 改造为**零依赖、可自动检索更新并自动发布为公网网址**的站点，同时内置面向 ChatGPT 的结构化接口。

---

## 一、3 分钟上线为公网自动更新网址（GitHub Pages，免费）

1. 在 [GitHub](https://github.com/new) 新建一个公开仓库（例如 `ai-math-tracker`）。
2. 将本目录 `D:\Users\Chen Yi Jie\Documents\ChatGPT\math\site\` 内的**所有文件**（注意包含隐藏文件夹 `.github/`）上传/推送到仓库的 `main` 分支：
   - 如果使用 GitHub Desktop：选择 `Add local repository` / `Publish repository` 即可。
   - 如果使用命令行（安装 Git 后）：
     ```bash
     cd "D:\Users\Chen Yi Jie\Documents\ChatGPT\math\site"
     git init -b main
     git add .
     git commit -m "init: AI math auto-tracker"
     git remote add origin https://github.com/<你的用户名>/ai-math-tracker.git
     git push -u origin main
     ```
3. 打开仓库的 **Settings → Pages → Source**，选择 **GitHub Actions**。
4. 打开仓库的 **Actions** 页面，点击 `Auto-Update AI Math Tracker` → **Run workflow** 触发首次构建部署。
5. 部署完成后，你将获得永久公网地址：
   - 交互式网页：`https://<你的用户名>.github.io/ai-math-tracker/`
   - **最新更新摘要（给 ChatGPT 阅读最友好）**：`https://<你的用户名>.github.io/ai-math-tracker/updates.md`
   - **最新 30 条结构化数据（JSON）**：`https://<你的用户名>.github.io/ai-math-tracker/latest.json`
   - **全量索引（JSON）**：`https://<你的用户名>.github.io/ai-math-tracker/data.json`
   - **Custom GPT Action 描述（OpenAPI 3.1）**：`https://<你的用户名>.github.io/ai-math-tracker/openapi.json`
   - **RSS / Atom 订阅源**：`https://<你的用户名>.github.io/ai-math-tracker/feed.xml`
   - **大模型索引清单**：`https://<你的用户名>.github.io/ai-math-tracker/llms.txt`

> 之后每 **30 分钟**，GitHub Actions 会自动检查以下数据源：
> - `github.com/openai/math`（`history.md` 与最新 commits）
> - `github.com/openai/ten-proofs`、`github.com/openai/NavierStokesAndEuler`
> - `github.com/anthropics/formal-math`（最新 PR / commits）
> - `math.mit.edu/~drew/`（Andrew Sutherland 的独立 Lean 复核索引）
> - `export.arxiv.org`（最新 Lean 4 / 形式化证明数学预印本，单独归为补充区）
>
> 一旦发现新成果，自动去重写入 `data/updates.json`，重新生成网页和全部接口并发布上线。你也可以随时在 Actions 页面手动点 **Run workflow** 立即触发。

---

## 二、把网址植入 ChatGPT 的 3 种方式

### 方式 1：直接发给 ChatGPT 对话检索（最简单）
直接把下面提示词发给 ChatGPT（替换 `<你的用户名>`）：

```text
请检索并阅读 https://<你的用户名>.github.io/ai-math-tracker/updates.md
（如需查看完整历史条目，再读取 /data.json）。
总结自 2026-12-27 以来新增的 AI 数学突破，按团队（GPT / Claude / 独立复核 / arXiv）分类列出日期、标题、核心结论与原始链接。
```

### 方式 2：创建 Custom GPT + Actions（最强大，模型实时调用 API）
1. 在 ChatGPT 中进入 **Explore GPTs → Create**。
2. 在 **Instructions** 中写入：
   ```text
   你是 AI 数学突破追踪助手。当用户询问最新 AI 数学成果、某个猜想是否已被形式化或近期动态时，优先调用 getLatestUpdates 获取最新更新，需要查历史条目时调用 getFullIndex。回答时必须标注日期、团队、材料状态（公开 Lean / 独立复核 / 条件证明 / 预印本）并附上原始链接。
   ```
3. 在 **Actions → Create new action → Import from URL** 中填入：
   ```text
   https://<你的用户名>.github.io/ai-math-tracker/openapi.json
   ```
   （Authentication 选择 **None** 即可，因为站点是公开只读的。）
4. 保存后，你的 Custom GPT 每次被问到就能实时拉取这个网址的最新数据！

### 方式 3：配合 ChatGPT 定时任务 / RSS 推送
- 在 ChatGPT 中创建 **Scheduled Task**，设置每天或每周自动执行方式 1 的提示词，向你汇报最新 AI 数学突破。
- 也可以把 `/feed.xml` 添加到 RSS 阅读器 / Slack / Discord / Zapier，有新条目立即推送通知。

---

## 三、本地常用命令

```bash
cd "D:\Users\Chen Yi Jie\Documents\ChatGPT\math\site"
npm run fetch     # 立即从实时数据源抓一次新成果
npm run build     # 重新生成 dist/ 网页和全部 JSON/MD/OpenAPI 文件
npm run update    # 一键抓取 + 重建
npm run serve     # 启动本地预览 http://127.0.0.1:4173/
```
