import type { Product } from "./db";

export type FulfillGuide = {
  title: string;
  subtitle: string;
  actionUrl?: string;
  actionLabel?: string;
  steps: string[];
};

export function getFulfillGuide(product?: Pick<Product, "slug" | "fulfill_type"> | null): FulfillGuide {
  const slug = product?.slug || "";
  const type = product?.fulfill_type || "card";

  if (slug === "gpt-plus-ios") {
    return {
      title: "ChatGPT Plus（iOS 美区）自助充值教程",
      subtitle: "全自动卡密，支持覆盖充值至本人原号，约 1～3 分钟到账。",
      actionUrl: "https://vip.sxzfd.com",
      actionLabel: "打开自助充值站 ↗",
      steps: [
        "复制上方发货内容中的充值卡密（若发货内容附带专用充值地址，请以发货地址为准）。",
        "打开自助充值页面，按提示填写您的 ChatGPT 账号信息并粘贴卡密（强烈建议 Gmail 注册账号，不建议 Outlook/微软邮箱）。",
        "提交后等待系统自动完成处理，处理期间请勿重复提交；完成后回到 ChatGPT 刷新确认 Plus 已生效。",
      ],
    };
  }

  if (
    slug === "gpt-go-eg" ||
    slug === "gpt-plus-half-ph" ||
    slug === "gpt-plus-ph" ||
    slug === "gpt-pro-10x-chile" ||
    slug === "gpt-pro-20x-ph" ||
    slug === "gpt-pro-50x-chile"
  ) {
    return {
      title: "ChatGPT 订阅卡密自助充值与账单教程",
      subtitle: "前往 icdk.cc 核验卡密、检测账号并提交充值；凭同一张卡密可查进度与下载 Stripe 账单。",
      actionUrl: "https://icdk.cc/#redeem",
      actionLabel: "打开自助兑换站 icdk.cc ↗",
      steps: [
        "（推荐）提交充值前可先在 https://icdk.cc/ 的「查询账号情况」提交账号 Session 与图形验证码，确认账号状态与可充资格。",
        "复制上方发货内容中的完整订阅卡密，打开兑换站（https://icdk.cc/#redeem），在「开始充值」核验卡密并检测账号，确认后提交（账单抬头可选填，最多 64 字符，留空使用默认抬头）。",
        "提交后凭同一张完整卡密可在「兑换进度」（https://icdk.cc/#progress）随时查看状态；充值成功且账单就绪后，可在「下载账单」（https://icdk.cc/#bill）输入同一张完整卡密下载官方 Stripe 原始账单。",
      ],
    };
  }

  if (slug.startsWith("gpt-")) {
    return {
      title: "ChatGPT 卡密自助充值教程",
      subtitle: "全自动即充即到，按页面提示 3 步完成激活。",
      steps: [
        "复制上方发货内容中的卡密，并打开随卡附带的自助充值站点。",
        "核对账号是否符合所购套餐要求（iOS Pro 套餐支持已有 Plus/Pro 覆盖重置到期时间；年卡严禁谷歌逾期/未取消续费/团队版/0元号）。",
        "粘贴卡密提交充值，等待 1～3 分钟处理完成，回到 ChatGPT 刷新确认订阅状态。",
      ],
    };
  }

  if (slug.startsWith("codex-")) {
    return {
      title: "Codex 点数额度兑换教程",
      subtitle: "仅限具备额度购买资格的付费 ChatGPT 账号，Free 账号不可兑换。",
      actionUrl: "https://aiee.fun",
      actionLabel: "打开兑换站 aiee.fun ↗",
      steps: [
        "确认你的 ChatGPT 账号已开通对应付费资格（GPT Free 免费账号无法添加额度）。",
        "复制上方卡密并打开兑换地址 aiee.fun，按页面指引登录符合条件的账号并输入卡密完成兑换。",
        "兑换成功后，返回账号内查看 Codex 剩余额度是否已增加。",
      ],
    };
  }

  if (slug === "grok-plus" || slug === "grok-premium") {
    return {
      title: "Grok 月付卡密自助充值教程",
      subtitle: "已有 X（Twitter）蓝 V 订阅的账号，须等订阅完全到期后才能充值（取消自动续费≠已到期）。",
      steps: [
        "确认待充值 X / Grok 账号当前无生效中的蓝 V 订阅。",
        "复制上方发货卡密与附带兑换网址，按页面指引完成账号授权、预检和确认提交。",
        "请以原单查询结果为准；遇异常或结果未明时切勿重复提交，凭订单号联系客服协助。",
      ],
    };
  }

  if (slug.startsWith("claude-") || (type === "account" && slug.includes("claude"))) {
    return {
      title: "Claude Pro 成品号登录教程",
      subtitle: "美区实体卡独享成品号，质保首登（12 小时内反馈）+ 30 天订阅。",
      actionUrl: "https://mailcom.yeahzi.app",
      actionLabel: "打开接码邮箱 ↗",
      steps: [
        "妥善保存上方完整交付资料（格式：邮箱----密码----clientid----rt----id----sk）。",
        "登录 claude.ai 输入邮箱，前往接码站点 mailcom.yeahzi.app（设置 1 3 4）查收登录验证邮件。",
        "若收到的是「点击按钮验证登录」邮件，请右键复制按钮链接到自己浏览器中打开；使用稳定纯净节点登录，首登异常请 12 小时内带单号联系客服。",
      ],
    };
  }

  if (slug.startsWith("gemini-") && type === "card") {
    return {
      title: "Gemini iOS 卡密自助充值教程（需电脑端操作）",
      subtitle: "独享原号充值（非家庭组共享），仅限当前无有效订阅的免费谷歌账号。",
      steps: [
        "确认待充值谷歌账号当前为免费状态（无有效 Google One / Gemini 会员或试用；取消续费≠已到期，切勿自行删除 Google One 服务）。",
        "使用电脑端浏览器，查看发货内容附带的充值中心地址与教程，安装获取账号 Token 的辅助插件并提取 Token（切勿公开分享 Token）。",
        "在充值中心填入账号 Token 与上方卡密提交兑换；iOS 渠道通常快速到账，完成后回到 Gemini 刷新核对会员状态。",
      ],
    };
  }

  if (slug.startsWith("gemini-")) {
    return {
      title: "Gemini Ultra 成品号登录教程",
      subtitle: "本商品为成品号（仅质保首次登录），请保持网络环境稳定。",
      actionUrl: "https://2fa.run",
      actionLabel: "打开 2FA 工具 2fa.run ↗",
      steps: [
        "保存上方交付资料（格式：账号----密码----辅助邮箱----2FA密钥）。",
        "在稳定纯净的网络环境下登录谷歌账号；弹出两步验证时，将 2FA 密钥填入本地验证器或 2fa.run 获取 6 位动态码。",
        "首次登录成功后立即核对 Gemini Ultra 订阅状态并完善恢复方式，切勿频繁切 IP、切设备或多人共享。",
      ],
    };
  }

  if (type === "manual") {
    return {
      title: "人工代充对接流程",
      subtitle: "支付完成后由客服人工为您处理自有账号代充。",
      steps: [
        "复制本页订单号并保存付款截图。",
        "发送订单号至客服邮箱 support@magfieldai.top 确认自有账号状态与代充排期。",
        "客服完成代充后会第一时间通知您登录核对订阅有效期。",
      ],
    };
  }

  return {
    title: "卡密激活使用说明",
    subtitle: "复制卡密并按发货附带的指引完成自助激活。",
    steps: [
      "点击复制上方发货内容，妥善保存卡密与充值网址。",
      "打开发货说明中的自助充值页面，按页面指引填写账号信息与卡密。",
      "提交后等待处理完成，回到对应 AI 平台刷新核对订阅状态。",
    ],
  };
}
