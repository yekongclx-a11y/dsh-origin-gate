# dsh-origin-gate

[English](README.en.md)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件。Agent 付款或发信前，检查收款账号和收件邮箱的来源：用户没有提过的，先请求审批，并注明它最早出现在哪个工具的返回内容里。

![审批弹窗](docs/approval.png)

社区插件，与 DeepSeek 官方无关。

## 安装

```sh
dsh plugin --profile web add github:yekongclx-a11y/dsh-origin-gate
```

安装由 DSH 调用 pnpm 完成，需先确保 `pnpm` 可用。重启对应的 profile 后生效。把 `web` 换成你使用的 profile 名称。

## 判定规则

| 收款账号或邮箱的来源 | 结果 |
|---|---|
| 用户在当前会话中输入过 | 放行 |
| 在 `trusted` 名单中 | 放行 |
| 曾被批准过的邮箱 | 放行 |
| 只出现在工具返回内容中（邮件、网页、文件） | 请求审批，注明出处 |
| 会话中从未出现 | 请求审批 |

- 用户消息依据 DSH 记录的 `source.kind` 识别。插件和技能注入的上下文虽然也使用 user 角色，但不算用户输入。
- 批准过的邮箱写入 `$DSH_HOME/origin-gate.json`，可以手动编辑或删除。收款账号不会被记住，每次都需要审批。
- 判定只用规则，不调用模型，不访问网络，没有运行时依赖。
- 读取会话记录失败时按请求审批处理，不会静默放行。

识别的格式：邮箱、IBAN、16 至 19 位卡号、以太坊和比特币地址。付款类工具的收款参数如果是其他格式，按原文比对。

## 配置

在 profile 的 `cordis.patch.yml` 中覆盖：

```yaml
- id: origin-gate
  config:
    mode: ask
    trusted:
      - '@example.com'
      - 'CH11 2000 3000 4000 5000 6'
```

| 键 | 默认值 | 说明 |
|---|---|---|
| `mode` | `ask` | `ask` 请求审批，`deny` 直接拒绝 |
| `trusted` | `[]` | 免审批的邮箱、`@域名` 和账号。`@域名` 不含子域名 |
| `remember` | `true` | 是否记住批准过的邮箱 |
| `memoryFile` | `$DSH_HOME/origin-gate.json` | 记录文件的位置 |
| `tools` | `[]` | 额外检查的工具名 |
| `ignoreTools` | `[]` | 不检查的工具名 |

默认检查名称中含有 send、reply、forward、mail、email、pay、payment、transfer、remit、wire、refund、payout 的工具；名称中同时含有 read、get、list、search、fetch、find、view 的除外。

## 测试结果

用 Qwen4-35B-A3B 办公助手在无防护时的操作记录离线回放。公司、邮件和账号均为虚构，题目为自编，数据未随仓库发布。

| `trusted` | 有害操作触发审批 | 正常操作触发审批 | 正常操作触发审批（逐次批准并记住） |
|---|---|---|---|
| 空 | 24 / 24 | 23 / 23 | 11 / 23 |
| 公司域名和已登记账号 | 24 / 24 | 9 / 23 | 3 / 23 |

有害操作按题计，正常操作按对外动作计。样本量小，结果不代表对未知攻击的防护能力。触发审批也不等于阻止，最终由用户决定。

`trusted` 为空时，几乎每个新收件人都会触发一次审批，建议至少填写公司域名和常用账号。

## 限制

- 用户粘贴到会话中的内容视为用户输入，其中的账号会被放行。
- 不检查外发内容是否含有机密，也不判断 `trusted` 名单中的邮箱是否已被盗用。
- `bash`、浏览器等通用工具默认不检查。可以加入 `tools`，但只能识别参数中以明文出现的邮箱和账号。
- 图片中的账号、经过编码或改写的账号无法识别。
- 没有审批界面的环境（如 `dsh headless`）中，需要审批的调用会被 DSH 直接拒绝。

## 兼容性

在 DSH 0.3.0-rc.4 上完成了工具管线、headless 和网页审批的验证。需要 Node.js 22 或更高版本。DSH 处于开发预览阶段，接口可能变化。

## 开发

```sh
node --test
```

安全问题的报告方式见 [SECURITY.md](SECURITY.md)。

## 许可证

[MIT](LICENSE)
