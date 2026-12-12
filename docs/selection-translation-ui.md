# 划词翻译 UI

状态：新版 UI 已获用户确认并实现。本稿取代原有“展开直接输入服务与模型”的设计。最新补充：API Key 保存到应用数据目录的普通 JSON 文件，不使用 Windows 凭据；图中的旧密钥说明以此补充为准。

设计先于实现，沿用已有截图中的暖白 / 墨黑、灰绿强调和轻量面板。Figma 可编辑设计：[配置列表与添加弹窗](https://www.figma.com/design/7d3IPviaBIH4PrTzGOPbQZ?node-id=12-168)、[开关、空状态与模型获取状态](https://www.figma.com/design/7d3IPviaBIH4PrTzGOPbQZ?node-id=12-266)。Figma 无 Windows 原字体，预览以 Noto Sans SC 替代；运行界面继续使用既有系统字体与 Georgia 正文。

## 偏好设置中的总开关

- 划词翻译默认关闭，只显示开关和一句说明。开关只放在偏好设置，不在阅读设置中重复设置。
- 开启后展开所有已保存配置及“添加配置”按钮；没有配置时显示“尚未添加翻译配置”和添加入口，不直接摊开表单。
- 开关关闭时收起列表、暂停划词翻译，保留配置和当前选择。
- 开启但尚无可用配置时，引导添加，正文不发送请求。

## 配置列表

- 可保存多份配置，包括同一提供商下的不同模型或不同密钥。
- 每行显示提供商、自动编号、模型和“API Key 已保存”。不显示真实 Key。
- 用同一组单选框选择当前配置，任何时刻最多选中一份。“使用中”标记与选中背景一致。
- 第一份配置保存后自动选中；继续添加时保留原选中项，由用户决定是否切换。
- 本轮不额外增加用户自填配置名、基础地址或手填模型名。

## 添加配置弹窗

- 点击“添加配置”才打开独立弹窗，字段顺序为模型提供商、API Key、模型。
- 提供商使用下拉列表，当前只有 DeepSeek。后续新增提供商不改变列表与弹窗结构。
- API Key 为用户输入的密码字段；不自动回显已有密钥。
- DeepSeek 的模型接口通过 API Key 认证，所以选择提供商后，填写 Key 才能自动获取模型。未填时模型列表禁用，并显示“填写 API Key 后自动获取模型”。
- Key 输入完成后自动获取；正在获取时显示加载状态；失败时显示原因与“重新获取”按钮。
- 获取成功后，模型下拉列表使用接口返回项，用户从中选择。图中的模型名称仅为设计示例，不是未来实现中的硬编码列表。
- Key 改变或提供商改变后，旧模型列表与选项失效，重新获取后再选择，避免保存不匹配的模型。
- 未填 Key、尚未获得模型或未选择模型时，“保存配置”不可用。取消关闭弹窗并丢弃未保存输入。
- 保存成功关闭弹窗，新配置出现在列表中。获取模型仅调用模型列表接口，不发送书籍文本或生成测试译文。
- 官方接口依据：[DeepSeek GET /models](https://api-docs.deepseek.com/api/list-models/)。模型发现成功不能替代真实翻译时的错误处理。

## 保留的阅读交互

- 选词后仅显示“翻译”按钮。点击才发送选词及所在句子，浮层显示简短译文、耗时或缓存状态，支持取消 / 重试。
- 浮层不插入正文、不改变分页；翻页、换书、新选区或 Esc 关闭旧浮层并取消旧请求。沉浸模式下也可使用。
- API Key 不显示在译文中，不进入 localStorage 或书单导出，按用户要求保存在普通 JSON 配置文件中。

## 设计交付

- `artifacts/figma-translation-profiles-v2.png`：配置列表、唯一选择和添加表单。
- `artifacts/figma-translation-states-v2.png`：关闭、开启无配置、等待 Key、模型加载与失败状态。
- 以上是 Figma 可编辑图层的设计导出，不是已经运行的应用截图。本轮未调用用户模型服务，也没有保存真实 API Key。

## 实现与验证

### 已确认并实现：获取 API Key

- 用户新建议：选择模型提供商后，在 API Key 标签右侧显示“获取 API Key”链接。
- DeepSeek 对应官方页面 `https://platform.deepseek.com/api_keys`，地址已从官方 API 文档中的密钥申请链接核对。
- 点击后在系统默认浏览器打开；用户登录 / 创建密钥后回到 Folio 填写。不会自动创建或读取用户的密钥。
- 链接目的地按提供商映射，不拼接输入框中的 API Key，也不在书内 iframe 中加载外部平台。
- [Figma 补充设计](https://www.figma.com/design/7d3IPviaBIH4PrTzGOPbQZ?node-id=18-90) 已获用户确认并实现。设计预览为 `artifacts/figma-api-key-link.png`，运行截图为 `artifacts/ui/folio-api-key-link.png`。
- 通过 Tauri 官方 opener 由宿主打开固定映射的地址；只传递提供商名称，不传入 API Key 或任意 URL。浏览器预览使用相同地址的新标签链接。
- 打开失败保留当前 Key、模型和表单；链接可通过 Tab / Enter 操作，嵌套弹窗的焦点限制包含该链接。
- 本轮构建通过，8 项翻译界面测试与 10 项 Rust 测试通过。修复本地测试服务器在 Windows 下的非阻塞套接字，以及并行临时目录重名问题。
- 真实 Tauri 验证通过系统浏览器打开官方页面，记录为 `artifacts/native-translation-verification.json`。未进行账号登录、密钥创建或真实付费翻译。

### 已有功能

- 应用截图：`artifacts/ui/folio-translation-profiles.png`、`folio-translation-add.png`、`folio-selection-translation.png`。浏览器使用模拟 IPC 与测试数据，不代表真实云端速度。
- `.\folio.cmd build` 通过；28 项 Chrome 回归通过，包含 7 项翻译测试，覆盖多配置单选、开关保留、自动模型列表、Key 更改竞态、错误重试、取消、句子提取和沉浸模式。
- `cargo test --workspace`：9 项通过。翻译服务使用真实本地 HTTP 测试接口验证 GET 模型列表、独立 Key、POST 参数、缓存隔离、取消与 JSON 文件保存。
- 真实 Tauri / WebView2 独立窗口通过：加载两份虚构测试配置、单选切换、普通 JSON 保存、添加弹窗、浅深主题、正文与沉浸模式选词。记录为 `artifacts/native-translation-verification.json`；截图为 `artifacts/ui/folio-native-translation-{profiles,add,profiles-dark,selection}.png`。未向 DeepSeek 发送测试密钥。
- 原始单配置文件不含可用 Key 时显示重新添加提示；损坏的配置文件明确报错，不静默覆盖。
- 没有使用用户真实 API Key，因此 DeepSeek 的真实模型列表、翻译质量与网络响应耗时尚未实测。
