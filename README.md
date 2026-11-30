# Magfield

Astro 商店。首页选套餐、验证邮箱、付款。用户可从历史订单查看发货内容。

## 本地运行

使用 Node 22（最低 22.19）。执行 `npm ci`、`npm run dev`，访问 http://localhost:3070。环境变量见 [.env.example](.env.example)。

要查看付款后卡密、成品号和充值入口的页面样式，可直接使用隔离的本地数据库和示例发货数据：

```bash
APP_BASE_URL=http://localhost:3070 \
DATABASE_PATH=/tmp/magfield-preview.db \
ALLOW_PAYMENT_SIMULATE=1 DAITU_FULFILL_DRY_RUN=1 \
npm run dev -- --host 127.0.0.1
```

在首页选择套餐，用「开发调试」登录并继续付款，在付款页点「模拟支付」。本地会显示示例卡密或成品号和对应使用说明。真实发货内容来自供应商，样例用于检查展示和交互。首次运行建议选择独立、未使用过的数据库路径。

## 发布

运行 `npm run typecheck`、`npm run build` 和 `npm start`。生产启动脚本会校验 HTTPS 站点地址、邮件配置和密钥。开启后台需配置至少 16 位的密码及验证器动态码密钥。支付模拟和验证码回显只在本地开发可用。

记录发布提交、配置来源和数据库位置。升级前备份 SQLite 与 WAL，初次启动会加密现存发货资料。将 `ORDER_SECRET_KEY` 与备份分开保管，恢复时使用同一把密钥。可用 `openssl rand -hex 32` 生成该密钥。

后台对账在进程收到首个动态请求后运行。部署后对首页发一次健康检查，并监控后台对账与履约日志。前置代理应使用可信入口、覆盖转发头并设置请求体上限，避免直接公开 Node 监听端口。

`/docs/`、`/onboarding/`、`/connect/`、`/pay/` 和 `/pitch/` 提供历史 Frely 演示入口。演示源码位于 `pitch/slides.md`，现有 Slidev 静态产物位于 `public/pitch/`。
