<h1 align="center">ArchPoster</h1>

<p align="center">
  把 <a href="https://github.com/luckyhong/archatlas">archatlas</a> 产出的、有据可查的
  <code>project-profile.json</code>，渲染成一张精美、详细的<strong>静态</strong>架构图——
  和 <a href="https://github.com/tt-a1i/archify">archify</a> 完全独立的另一套视觉风格，
  不依赖 archify。
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white">
  <img alt="Status" src="https://img.shields.io/badge/status-v0.1%20early-orange">
  <a href="README.md"><img alt="English" src="https://img.shields.io/badge/docs-English-informational"></a>
</p>

## 为什么在 archify 之外还需要这个

[archify](https://github.com/tt-a1i/archify) 从一份类型化 JSON 描述渲染出精美的
**交互式** HTML 图表（平移缩放、搜索、主题切换）。ArchPoster 回答的是另一个更窄的问题：
**"我就要一张静态、详细、优雅的图片"——不需要浏览器交互，不依赖 archify 的 schema，
也完全不依赖 archify 这个 skill。** 输入是同一份有据可查的 `project-profile.json`
（archatlas 产出），但渲染路径完全独立，底层用的是 [D2](https://d2lang.com)。

两者都是"生成架构图"这个问题的合理答案——按你实际需要的产出形态选一个，谁也不替代谁。

## 工作原理

```
project-profile.json ──▶ mappers/to-d2.mjs ──▶ .d2 脚本 ──▶ d2 CLI ──▶ 静态 SVG/PNG/PDF
```

读代码、产出有据可查的分析结果这件事，一直是 archatlas 的活。ArchPoster 只负责把这份
profile 翻译成 D2 的图表语言并渲染出来——不会重新分析代码。

## 它做什么

1. **渲染整个项目为一张图**，或者用 **`--scope <moduleId>`** 只渲染某个模块及其完整子树
   （比 archify 单层子模块的限制更深——D2 的嵌套容器没有那个约束）。跨越 scope 边界的
   关系会把对方模块以"外部引用"的浅色节点带进来，而不是悄悄丢掉这条证据。
2. **把互不相连的模块分组，而不是任由它们散落各处。** D2 的免费布局引擎（dagre/elk）
   会把互不相关的子图铺得到处都是空白，而且没有可调的间距参数——这一点核实过
   （直接查了已安装引擎自己的 CLI 帮助），不是猜的。ArchPoster 自己检测图中的连通分量，
   把除主要分量以外的都收进一个紧凑的"Other modules"容器里。
3. **颜色和形状真正传递信息**：业务 / 基础设施 / 共享模块有各自不同的填充色（用直接
   挂在每个图形上的样式实现——发现 D2 的 `classes` 机制在图形成为连接线端点的那一刻就会
   丢失填充色，这个问题复现到了两个图形加一条连接线的最小案例）；基础设施模块按关键词
   推断形状（数据库 → 圆柱体，队列 → 队列形状，鉴权 → 六边形，云 → 云形状）。
4. **引用直接变成图片上的脚注，而不只是悬浮提示**——模块的主要证据来源（`path:line`）
   在静态图片上就能看到，不需要靠交互才能看到。

## 安装

```bash
brew install d2   # https://d2lang.com/tour/install
npx skills add luckyhong/archatlas -g   # 产出这里要读的 project-profile.json
```

## 快速开始

```bash
node bin/archposter.mjs doctor
node bin/archposter.mjs render profile.json --out architecture.png
node bin/archposter.mjs render profile.json --out orders-module.png --scope orders
```

## 示例

[`examples/`](examples/) 里是真实、可复现的产出——不是插画：

| 文件 | 展示的内容 |
|---|---|
| [`archatlas-self.png`](examples/archatlas-self.png) | archatlas 分析自身仓库（4 个模块） |
| [`sample-ios-app.png`](examples/sample-ios-app.png) | 一个脱敏的真实生产 iOS App 结构镜像（15 个模块），带真实的嵌套子模块和一个互不相连的模块簇 |
| [`sample-ios-app-features-detail.png`](examples/sample-ios-app-features-detail.png) | 同一份 profile 上跑 `--scope features`——模块详情视图 |
| [`sequence-spike-login.d2`](examples/sequence-spike-login.d2) / [`sequence-spike-async-job.d2`](examples/sequence-spike-async-job.d2) | 手写（非生成）的时序图，用来验证 D2 原生 `sequence_diagram` 的渲染质量——结论是够用 |

## 当前状态

早期阶段（`v0.1`）。核心渲染链路、连通分量分组、`--scope` 模块详情图，以及 D2 原生时序图
渲染（已验证质量、但还没接上真实 profile 数据）都已实现，并针对两份真实 profile 验证过。
要从真实代码产出时序图（而不只是手写样例），需要先在 archatlas 的 profile schema 里加一个
`scenarios[]` 的概念——这是单独的、更大的一块工作，已记录但还没开始。

## 协议

MIT
