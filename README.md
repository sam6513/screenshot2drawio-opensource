<img src="docs/assets/hero.svg" width="100%" alt="图转图 · 把截图变成可编辑的 Draw.io 流程图">

# Screenshot to Draw.io · 图转图

粘贴流程图截图，核对识别出的文字、节点和连线，再下载可编辑的 `.drawio` 文件。只有工艺描述时，也可以从文字生成流程图。

![粘贴采样流程截图后，页面显示图片预览和开始转换按钮](docs/assets/web.png)

## 给 Agent 的说明

把下面这段发给 AI Agent，即可请它在本机安装并启动项目。

```markdown
请帮我在本机启动图转图（https://github.com/sam6513/screenshot2drawio-opensource）。

1. 克隆项目并进入目录
   git clone https://github.com/sam6513/screenshot2drawio-opensource.git
   cd screenshot2drawio-opensource
2. 复制配置文件
   cp .env.example .env
   请向我索取 DEEPSEEK_API_KEY，通过安全方式写入 .env，不要回显或提交密钥。
3. 启动服务并检查状态
   docker compose up -d --build
   docker compose ps
   curl -fsS http://127.0.0.1:18188/healthz
4. 确认首页可用后，把 http://127.0.0.1:18188 发给我。
```

## 适用范围

适合**个人或可信内网自托管**。没有登录和用量控制，任何能访问服务的人都能消耗您的 DeepSeek 额度。默认仅监听本机。跨设备使用时，请在反向代理上配置 HTTPS 和访问控制，并同步修改 `APP_ORIGIN`。请勿直接开放公网访问。

- 图片、工艺描述、改图时的画布和相关对话会发送至 DeepSeek。启用联网搜索时，模型可能发起搜索。仅处理获准交给这些服务的数据。
- 在线编辑依赖 [diagrams.net 嵌入页](https://embed.diagrams.net/)，该页面可以读取传入的图件。自托管应用仍需联网。
- 首次启动自动创建 SQLite 数据库，无需导入数据。匿名 HttpOnly Cookie 区分浏览器，清除后无法重新打开旧任务。结果和过程记录在任务结束 24 小时后过期，服务运行时自动清理。手动改图请及时下载。截图转换完成后，若编辑器尚未加载，可点「下载生成稿」取回原始 XML。

## 快速开始

### Docker Compose

安装 Docker 和 Compose v2，按上方命令克隆并配置 `.env`，在仓库根目录执行：

```sh
docker compose up -d --build
docker compose ps
```

打开 [本地首页](http://127.0.0.1:18188)。修改配置后执行 `docker compose up -d`。执行 `docker compose down` 停止服务并保留 `results` 数据卷。

### 本地开发

使用 Python 3.12 和 Node.js 22.12+。在仓库根目录复制 `.env.example` 为 `.env` 并填写密钥。以下命令适用于 macOS 和 Linux。

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r backend/requirements.txt
npm ci --prefix backend --ignore-scripts
npm ci --prefix web --ignore-scripts
npm run build --prefix web
set -a
. ./.env
set +a
python -m uvicorn backend.app:app --host 127.0.0.1 --port 18188
```

前端由同一个服务提供。修改前端后重新构建，首次构建后重启服务。任务进度保存在进程内，请使用单个 worker。本地数据写入 `data/`。

## 配置

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 空 | 仅后端读取。未填写时可打开首页，无法生成图件 |
| `DEEPSEEK_MODEL` | `deepseek-flash` | 更换模型时请确认支持[视觉输入](https://api-docs.deepseek.com/guides/vision/) |
| `APP_ORIGIN` | `http://127.0.0.1:18188` | 必须与浏览器打开的协议、主机和端口一致，末尾不加斜杠 |

模型请求固定发往 `https://api.deepseek.com/chat/completions`。不要把密钥放进前端变量。可选的 [Nginx 模板](deploy/nginx.conf) 只监听本机 8081 端口，使用时将来源改为 `http://127.0.0.1:8081`。

## 转换和复核

拖入或粘贴 PNG、JPEG、WebP 图片，点击「开始转换」。图片编码后的数据地址最长 1,400 万字符，网页限制原图不超过 10 MiB。也可点「用文字生成流程图」，输入不超过 3 万字符的工艺描述。

截图识别和改图最多等待 5 分钟，文字制图最多 10 分钟，生成中可以停止。模型输出达到长度上限时，服务会尝试恢复完整节点并标明截断。请核对数字、箭头方向和缺失分支。选中图形后可输入修改要求，也可以直接在画布上编辑。

## 验证

安装依赖后，从根目录运行。后端测试模拟 DeepSeek 响应，不需要真实密钥。

```sh
python -m unittest discover -s backend/tests
npm run build --prefix web
docker compose config -q
```

浏览器回归需安装 Chrome、执行 `python -m pip install playwright`。运行 `python web/tests/conversion_smoke.py` 可验证模拟模型响应下的真实上传、进度和下载流程，无需访问嵌入页。若能访问嵌入页，启动本地服务后，依次运行 `python web/tests/diagram_edit_smoke.py`、`python web/tests/editor_smoke.py` 和 `python web/tests/fresh_text_chat.py`。这些脚本模拟任务响应，使用真实编辑器。

## 许可

项目采用 [MIT 许可证](LICENSE)。第三方组件、外部编辑器和测试工具见[第三方声明](THIRD_PARTY_NOTICES.md)。
