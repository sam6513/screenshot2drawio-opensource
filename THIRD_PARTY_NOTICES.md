# Third-Party Notices

本项目自有代码采用 [MIT](LICENSE)。下列软件保留各自版权和许可证。版本来自 [Python 依赖](backend/requirements.txt)、[布局依赖锁](backend/package-lock.json)、[前端依赖锁](web/package-lock.json) 和 Python 3.12 验收环境。平台包按同版本合并列出。

## 运行时

| 组件与来源 | 协议 | 用途 |
| --- | --- | --- |
| [elkjs 0.11.0](https://github.com/kieler/elkjs/tree/v0.11.0) | [EPL-2.0](https://www.eclipse.org/legal/epl-2.0/) | 后端通过 Node.js 子进程重排节点，未修改上游代码 |
| [defusedxml 0.7.1](https://pypi.org/project/defusedxml/0.7.1/) | PSF License | 解析 XML |
| [uvicorn 0.38.0](https://pypi.org/project/uvicorn/0.38.0/)、[Starlette 0.50.0](https://pypi.org/project/starlette/0.50.0/)、[Click 8.5.1](https://pypi.org/project/click/8.5.1/) | BSD-3-Clause | HTTP 服务、路由与命令行 |
| [HTTPX 0.28.1](https://pypi.org/project/httpx/0.28.1/)、[httpcore 1.0.9](https://pypi.org/project/httpcore/1.0.9/)、[idna 3.22](https://pypi.org/project/idna/3.22/) | BSD-3-Clause | 模型请求与域名处理 |
| [certifi 2026.11.20](https://pypi.org/project/certifi/2026.11.20/) | MPL-2.0 | TLS 根证书集 |
| [typing_extensions 4.16.0](https://pypi.org/project/typing-extensions/4.16.0/) | PSF-2.0 | 类型兼容 |
| [@ungap/structured-clone 1.4.0](https://www.npmjs.com/package/@ungap/structured-clone/v/1.4.0) | ISC | Markdown 处理链 |

## 构建与测试

| 组件与来源 | 协议 | 用途 |
| --- | --- | --- |
| [TypeScript 7.0.2](https://github.com/microsoft/TypeScript) 及锁文件中的 @typescript/typescript-* | Apache-2.0 | 类型检查 |
| [detect-libc 2.1.2](https://www.npmjs.com/package/detect-libc/v/2.1.2) | Apache-2.0 | 原生模块平台检测 |
| [lightningcss 1.33.0](https://github.com/parcel-bundler/lightningcss) 及 lightningcss-* | MPL-2.0 | CSS 构建 |
| [picocolors 1.1.1](https://www.npmjs.com/package/picocolors/v/1.1.1) | ISC | 终端颜色 |
| [source-map-js 1.3.0](https://www.npmjs.com/package/source-map-js/v/1.3.0) | BSD-3-Clause | 源码映射 |
| [Playwright Python](https://github.com/microsoft/playwright-python)、[greenlet](https://github.com/python-greenlet/greenlet) | Apache-2.0、MIT AND PSF-2.0 | 可选浏览器测试，Chrome 由使用者安装 |

## 编辑器、界面与外部服务

- [draw.io / diagrams.net](https://github.com/jgraph/drawio) 源码采用 [Apache-2.0](https://github.com/jgraph/drawio/blob/dev/LICENSE)。应用通过 iframe 加载在线编辑器并交换图件，提供 [桌面版](https://github.com/jgraph/drawio-desktop) 下载链接。仓库和镜像均不分发编辑器、桌面安装包或图形库。在线服务、商标和第三方图形素材适用各自条款。
- 前端保留 DeepSeek Harness 的部分 UI 源码和素材，已精简本地化文案。原始 [MIT 声明](web/src/vendor/LICENSE.deepseek-harness) 随附。React、Phosphor Icons 及其他 MIT 依赖保留上游许可。
- [DeepSeek API](https://api-docs.deepseek.com/) 由用户自行开通。模型权重不随项目分发。
- Docker 使用 [Python](https://docs.python.org/3/license.html) 和 [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) 官方镜像。基础系统及运行时内含组件适用各自许可。再次分发镜像或打包产物时，请保留随依赖提供的版权文本和源代码获取说明。
