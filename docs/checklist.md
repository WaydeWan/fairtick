# 提交前需要你亲自完成的事（时间均为太平洋时间 PT）

截止：**2026-12-08（周二）13:00 PT**。建议 12/8 上午录视频并提交。

## 1. 报名和团队
- [x] 在 https://hackathons.solana.com/hackathons/perps-and-prediction-markets 登录并报名：12/6 晚已确认，你的账号显示 "Registered"。
- [ ] 邀请队友：你决定先不邀请。以后要邀请，在提交表单里加；对方需要先在网站上设好用户名。

## 2. 绑定钱包（不绑定就无法提交）
- [ ] 提交页面（https://hackathons.solana.com/hackathons/perps-and-prediction-markets/submit）显示必须先绑定 Solana 钱包，才能提交和领奖。点 **Connect & Link Wallet**，用你自己的钱包（比如 Phantom 或 Solflare）连接并签名。
  - 只签“绑定钱包”这一条消息：它不是交易，也不花钱。如果钱包让你批准交易或付钱，就拒绝。
  - 助记词和私钥不要告诉任何人，也不要放进项目。

## 3. 填写 `.env`（`E:\fairtick\.env`，已被 git 忽略）
- [x] `OPENAI_API_KEY=`：12/6 晚已填好，AI 助手现在用 `gpt-6.2-sol` 回答。不填 key 时会改用内置解释（功能完整，只是措辞固定）。
  - 注意：你的 Windows **用户级环境变量**里有一个旧的 `OPENAI_API_KEY`，OpenAI 对它返回 401（无效）。现在 `.env` 里的值会优先生效；那个旧变量要不要删由你决定。
- [ ] `JUPITER_API_KEY=`（可选）：在 https://developers.jup.ag/portal 免费申请，报价刷新从 2.2 秒变成 1.1 秒，延迟测量更精细。
- [ ] 改完 `.env` 后重启服务器。

## 4. 让它多录一些数据
- [ ] 保持 `npm run serve`（或 `npm run dev`）一直运行，电脑不要休眠。录得越久，Lag Lab 和计分卡越有说服力。

## 5. 公开 GitHub 仓库
- [x] 公开仓库已建好：https://github.com/WaydeWan/fairtick （12/6 晚经你同意创建）。
- [x] 已确认 `.env`、`data/`、`node_modules/` 都不会被提交（都在 `.gitignore` 里）。
- [x] 提交作者名已从旧用户名 `Stella3l` 改成 `WaydeWan`；邮箱按你的选择保留 QQ 邮箱（会公开）。每个提交的原始时间都没变，因为带日期的提交记录本身就是"比赛期间开发"的证明。
- [ ] 项目用 MIT 许可证（`LICENSE`），版权写的是 "Fairtick contributors"；需要改就告诉我。

## 6. 录视频并上传
- [ ] 3 分钟宣传视频：按 `docs/pitch-video-script.md`。
- [ ] 5 分钟技术视频：按 `docs/tech-video-script.md`。
- [ ] 数字以录制时屏幕上的为准（脚本里方括号里的是 12/6 的示例）。
- [ ] 录制时注意：
  - 只展示模拟成交（paper fills）。**不要打开 "Show settled outcomes"**（它会显示已结算的模拟盈亏，可能有亏损）。
  - 不要启用 `ENABLE_ORDER_BUILDER`，不要展示任何真实下单。
  - 不要在镜头里粘贴别人的钱包地址。
  - 不要让 `.env`、终端里的 key 或浏览器里的私人标签页出现在画面里。
- [ ] 录屏工具：Windows 11 自带的 Clipchamp（开始菜单搜索 Clipchamp，新建视频，选“录制”里的屏幕录制）可以同时录麦克风，直接导出 1080p MP4。也可以用截图工具（Win+Shift+R）录屏。
- [ ] 录之前：浏览器打开 http://localhost:5173 ，窗口至少 1440×900，缩放 100%；打开 Windows 的“请勿打扰”，免得弹出通知。技术视频里讲代码时，用 VS Code 打开 `E:\fairtick` 并把字号调大。
- [ ] 先等一个新的 5 分钟市场刚开盘再录，看板和详情页的曲线更完整。
- [ ] 上传到 YouTube 并设为“不公开”（Unlisted），或者用 Loom；然后在无痕窗口里确认链接能播放。

## 7. 提交
- [ ] 文案从 `docs/submission.md` 复制，方括号里的数字换成当天屏幕上的。
- [ ] 填入两个视频链接（仓库链接已写进 `docs/submission.md`）。
- [ ] **12/8 13:00 PT 之前**提交。

## 8. 之后：Superteam × CoinGecko "Long Tail"（12/15）
- [ ] **12/12 15:59 PT 之前**自己申请 CoinGecko Analyst API key。
- 代码里价格来源已经是可替换接口（`server/feeds/types.ts` 的 `PriceSource`，在 `server/feeds/registry.ts` 注册），CoinGecko 数据会单独做成一个模块接进来。
